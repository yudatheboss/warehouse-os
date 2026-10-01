import type { Sql, Tx } from "./db";
import { listingKey, words } from "./reports/listing-key";

/**
 * Sales reports after they have been read: matching listing names to
 * products, spotting orders already counted, and the stock each sale will
 * come off. The reading itself is in src/lib/reports.
 */

export type ProductOption = {
  id: number;
  sku: string;
  name: string;
  model_number: string;
  piece_name: string | null;
  pack_size: number | null;
};

/**
 * How many pieces one sale of a listing takes, when its name says so:
 * "Vertuo pods 10 pack", "12pk", "10 ct", "x12". Null when it does not.
 */
export function piecesFromName(listingName: string): number | null {
  const m =
    /(\d{1,4})\s*-?\s*(?:pk|packs?|ct|count|pcs?|pieces?|pods?|capsules?)\b/i.exec(listingName) ??
    /\bx\s*(\d{1,4})\b/i.exec(listingName);
  const n = m ? Number(m[1]) : 0;
  return n >= 1 ? n : null;
}

/** Products ranked by how many words they share with a listing name. Suggestions only. */
export function suggestProducts(
  listingName: string,
  products: ProductOption[],
  knownNames: { product_id: number; example: string }[],
  limit = 3,
): ProductOption[] {
  const target = words(listingName);
  if (!target.size) return [];
  const scored = products.map((p) => {
    const pool = new Set([
      ...words(p.name),
      ...words(p.sku),
      ...words(p.model_number),
      ...knownNames.filter((n) => n.product_id === p.id).flatMap((n) => [...words(n.example)]),
    ]);
    let shared = 0;
    for (const w of target) if (pool.has(w)) shared++;
    return { p, score: shared / target.size };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.p.sku.localeCompare(b.p.sku))
    .slice(0, limit)
    .map((s) => s.p);
}

export { listingKey };

/**
 * Lines of a report whose order was already counted in a confirmed report.
 * A cut-off order ID ("3vzkEfLB3C9T6PtsWvnh") matches a full one that starts
 * with it, either way round.
 */
export async function duplicateLines(sql: Sql | Tx, reportId: number): Promise<Map<number, number>> {
  const rows = await sql<{ line_id: number; other_report: number }[]>`
    SELECT DISTINCT ON (n.id) n.id AS line_id, o.report_id AS other_report
    FROM sale_lines n
    JOIN sale_lines o ON o.status = 'sold' AND o.report_id <> n.report_id AND o.order_id <> '' AND (
         o.order_id = n.order_id
      OR (n.order_id_truncated AND o.order_id LIKE n.order_id || '%')
      OR (o.order_id_truncated AND n.order_id LIKE o.order_id || '%')
    )
    WHERE n.report_id = ${reportId} AND n.order_id <> ''
    ORDER BY n.id, o.report_id
  `;
  return new Map(rows.map((r) => [r.line_id, r.other_report]));
}

export type ReportGroup = {
  listing_key: string;
  listing_name: string;
  product_id: number | null;
  pieces_per_sale: number;
  qty: number;
  gross_cents: number;
  supplier_cents: number;
  seller_cents: number;
  lines: number;
};

/** The report's lines grouped by listing name, in the order they first appear. */
export async function reportGroups(sql: Sql | Tx, reportId: number): Promise<ReportGroup[]> {
  return sql<ReportGroup[]>`
    SELECT listing_key,
           (array_agg(listing_name ORDER BY length(listing_name) DESC))[1] AS listing_name,
           min(product_id) AS product_id,
           max(pieces_per_sale)::int AS pieces_per_sale,
           sum(qty)::int AS qty,
           sum(gross_cents)::bigint AS gross_cents,
           sum(supplier_share_cents)::bigint AS supplier_cents,
           sum(seller_share_cents)::bigint AS seller_cents,
           count(*)::int AS lines
    FROM sale_lines WHERE report_id = ${reportId}
    GROUP BY listing_key
    ORDER BY min(line_no)
  `;
}

/** Processed units on hand of each product at one warehouse. */
export async function processedOnHand(sql: Sql | Tx, warehouseId: number): Promise<Map<number, number>> {
  const rows = await sql<{ product_id: number; n: number }[]>`
    SELECT product_id, coalesce(sum(qty), 0)::int AS n FROM movements
    WHERE warehouse_id = ${warehouseId} AND state = 'processed'
    GROUP BY product_id
  `;
  return new Map(rows.map((r) => [r.product_id, r.n]));
}

/**
 * The companies that can be the seller: everyone's company in People. The
 * report prints its supplier, so the seller starts as the company that is not
 * the supplier; when that does not settle it, the last seller used. It can be
 * changed before confirming.
 */
export async function sellerChoices(sql: Sql): Promise<string[]> {
  const rows = await sql<{ company: string }[]>`
    SELECT DISTINCT company FROM users WHERE archived_at IS NULL AND company <> '' ORDER BY company
  `;
  return rows.map((r) => r.company);
}

export async function defaultSeller(sql: Sql, supplier: string | null): Promise<string> {
  const s = (supplier ?? "").trim().toLowerCase();
  const others = (await sellerChoices(sql)).filter((c) => c.toLowerCase() !== s);
  if (s && others.length === 1) return others[0];
  const [last] = await sql<{ seller_name: string }[]>`
    SELECT seller_name FROM sales_reports WHERE seller_name <> '' AND status <> 'discarded' ORDER BY id DESC LIMIT 1
  `;
  return last?.seller_name ?? others[0] ?? "";
}
