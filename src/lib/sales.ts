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
  category: string;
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

/**
 * Products ranked by the words they share with a listing name. Suggestions
 * only. A word few products have ("pods") counts for more than one most of
 * them have ("nespresso", "vertuo"), and plurals match ("pods" and "pod").
 * Words that say nothing about which product it is ("machine", "with") are
 * ignored. A piece of a word the PDF broke ("magn?fica" reads as "magn",
 * "fica") still counts, a little less, when it is inside a longer word.
 */
const GENERIC = new Set(["machine", "machines", "with", "only", "and", "the", "for", "new", "used", "open", "box", "of", "in"]);

export function suggestProducts(
  listingName: string,
  products: ProductOption[],
  knownNames: { product_id: number; example: string }[],
  limit = 3,
): ProductOption[] {
  const stem = (w: string) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
  const bag = (s: string) => [...words(s)].filter((w) => !GENERIC.has(w)).map(stem);
  const target = new Set(bag(listingName));
  if (!target.size) return [];
  const pools = products.map((p) => ({
    p,
    pool: new Set([
      ...bag(p.name),
      ...bag(p.sku),
      ...bag(p.model_number),
      ...bag(p.category ?? ""),
      ...knownNames.filter((n) => n.product_id === p.id).flatMap((n) => bag(n.example)),
    ]),
  }));
  // Rarer words weigh more: log(products / products having the word).
  const weight = (w: string) => Math.log((pools.length + 1) / (1 + pools.filter((x) => x.pool.has(w)).length)) + 0.1;
  const total = [...target].reduce((t, w) => t + weight(w), 0);
  const hit = (w: string, pool: Set<string>) =>
    pool.has(w) ? 1 : w.length >= 4 && [...pool].some((x) => x.length > w.length && x.includes(w)) ? 0.7 : 0;
  return pools
    .map(({ p, pool }) => ({ p, score: [...target].reduce((t, w) => t + hit(w, pool) * weight(w), 0) / total }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name))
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
    JOIN sale_lines o ON o.status = 'sold' AND o.qty > 0 AND o.report_id <> n.report_id AND o.order_id <> '' AND (
         o.order_id = n.order_id
      OR (n.order_id_truncated AND o.order_id LIKE n.order_id || '%')
      OR (o.order_id_truncated AND n.order_id LIKE o.order_id || '%')
    )
    WHERE n.report_id = ${reportId} AND n.order_id <> '' AND n.qty > 0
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
    FROM sale_lines WHERE report_id = ${reportId} AND ${notReplaced(sql, reportId)}
    GROUP BY listing_key
    ORDER BY min(line_no)
  `;
}

/**
 * A summary line that later gave way to the report's own order lines is kept
 * as 'skipped', so the totals are not counted twice. A discarded report is all
 * 'skipped', and still shows what it said.
 */
export function notReplaced(sql: Sql | Tx, reportId: number) {
  return sql`(status <> 'skipped' OR NOT EXISTS (SELECT 1 FROM sale_lines x WHERE x.report_id = ${reportId} AND x.status <> 'skipped'))`;
}

/**
 * Processed units on hand at one warehouse, for every product. A model and its
 * master share one number: everything under the master together.
 */
export async function processedOnHand(sql: Sql | Tx, warehouseId: number): Promise<Map<number, number>> {
  const rows = await sql<{ product_id: number; n: number }[]>`
    WITH root AS (
      SELECT coalesce(x.master_id, x.id) AS root_id, coalesce(sum(m.qty), 0)::int AS n
      FROM movements m JOIN products x ON x.id = m.product_id
      WHERE m.warehouse_id = ${warehouseId} AND m.state = 'processed'
      GROUP BY 1
    )
    SELECT p.id AS product_id, r.n FROM products p JOIN root r ON r.root_id = coalesce(p.master_id, p.id)
  `;
  return new Map(rows.map((r) => [r.product_id, r.n]));
}

export type Waiting = { number: number; n: number; pushed: boolean; firstId: number; href: string };

/** "Acme Resale'", "the seller's". */
export function possessive(name: string): string {
  const n = name.trim();
  return `${n}${n.endsWith("s") ? "'" : "'s"}`;
}

/** "Acme Resale' software", "the seller's software". */
export function softwareOf(name: string | null | undefined): string {
  return `${possessive((name ?? "").trim() || "the seller")} software`;
}

/** Whether a report was sent by the seller's software (its activity row says via: push). */
export const pushedSql = (alias: string) =>
  `EXISTS (SELECT 1 FROM activity a WHERE a.entity = 'sales_report' AND a.entity_id = ${alias}.id AND a.after->>'via' = 'push')`;

/**
 * Reports waiting for review, one entry per warehouse and per way in (sent by
 * the seller's software, or uploaded by a person). Each says where to go: the
 * report itself when it is the only one, else that warehouse's Sales tab,
 * where drafts sit on top.
 */
export async function waitingByWarehouse(sql: Sql | Tx): Promise<Waiting[]> {
  const rows = await sql.unsafe<{ number: number; n: number; first_id: number; pushed: boolean }[]>(`
    SELECT w.number, ${pushedSql("r")} AS pushed, count(*)::int AS n, min(r.id)::int AS first_id
    FROM sales_reports r JOIN warehouses w ON w.id = r.warehouse_id
    WHERE r.status = 'draft'
    GROUP BY w.number, 2 ORDER BY w.number, 2 DESC
  `);
  return rows.map((r) => ({
    number: r.number,
    n: r.n,
    pushed: r.pushed,
    firstId: r.first_id,
    href: r.n === 1 ? `/sales/${r.first_id}` : `/warehouses/${r.number}?tab=sales`,
  }));
}
