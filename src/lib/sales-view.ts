import type { Sql } from "./db";

/**
 * Every sale line, read through one set of filters. The Sales page and its
 * export both use this, so what is shown is exactly what downloads.
 */

export type SalesFilters = {
  from: string | null; // sold on or after, YYYY-MM-DD
  to: string | null;
  product: number | null;
  warehouse: number | null; // warehouse number, as people see it
  channel: "" | "whatnot" | "tiktok";
  status: "counted" | "waiting" | "all";
};

const isDate = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

export function readFilters(q: Record<string, string | undefined>): SalesFilters {
  const n = (s: string | undefined) => (s && /^\d+$/.test(s) ? Number(s) : null);
  return {
    from: isDate(q.from),
    to: isDate(q.to),
    product: n(q.product),
    warehouse: n(q.warehouse),
    channel: q.channel === "whatnot" || q.channel === "tiktok" ? q.channel : "",
    status: q.status === "waiting" || q.status === "all" ? q.status : "counted",
  };
}

export function filterQuery(f: SalesFilters): string {
  const q = new URLSearchParams();
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  if (f.product) q.set("product", String(f.product));
  if (f.warehouse) q.set("warehouse", String(f.warehouse));
  if (f.channel) q.set("channel", f.channel);
  if (f.status !== "counted") q.set("status", f.status);
  return q.toString();
}

export type SaleRow = {
  id: number;
  report_id: number;
  report_date: Date | null;
  period_end: string | null; // the last day a multi-day statement covers (charts spread it; see src/lib/spread.ts)
  report_status: string;
  line_no: number;
  sold_on: Date | null;
  order_id: string;
  order_id_truncated: boolean;
  channel: string | null;
  listing_name: string;
  qty: number;
  pieces_per_sale: number;
  unit_price_cents: number;
  gross_cents: number;
  supplier_share_cents: number;
  seller_share_cents: number;
  status: string;
  warehouse: number;
  product_id: number | null;
  sku: string | null;
  name: string | null;
  piece_name: string | null;
};

/** Counted lines by default; "waiting" is drafts not yet confirmed. Duplicates and discarded reports never show. */
export async function saleRows(sql: Sql, f: SalesFilters): Promise<SaleRow[]> {
  const status =
    f.status === "counted"
      ? sql`l.status = 'sold'`
      : f.status === "waiting"
        ? sql`l.status = 'pending' AND r.status = 'draft'`
        : sql`(l.status = 'sold' OR (l.status = 'pending' AND r.status = 'draft'))`;
  return sql<SaleRow[]>`
    SELECT l.id, l.report_id, r.report_date, r.parsed->'statement'->>'period_end' AS period_end, r.status AS report_status, l.line_no, l.sold_on, l.order_id,
           l.order_id_truncated, l.channel, l.listing_name, l.qty, l.pieces_per_sale, l.unit_price_cents,
           l.gross_cents, l.supplier_share_cents, l.seller_share_cents, l.status, w.number AS warehouse,
           l.product_id, p.sku, p.name, p.piece_name
    FROM sale_lines l
    JOIN sales_reports r ON r.id = l.report_id
    JOIN warehouses w ON w.id = r.warehouse_id
    LEFT JOIN products p ON p.id = l.product_id
    WHERE ${status}
      ${f.from ? sql`AND l.sold_on >= ${f.from}::date` : sql``}
      ${f.to ? sql`AND l.sold_on <= ${f.to}::date` : sql``}
      ${f.product ? sql`AND l.product_id = ${f.product}` : sql``}
      ${f.warehouse ? sql`AND w.number = ${f.warehouse}` : sql``}
      ${f.channel ? sql`AND l.channel = ${f.channel}` : sql``}
    ORDER BY l.sold_on DESC NULLS LAST, l.report_id DESC, l.line_no
  `;
}
