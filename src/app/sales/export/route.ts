import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { toCsv } from "@/lib/csv";
import { readFilters, saleRows } from "@/lib/sales-view";

const money = (c: number) => (c / 100).toFixed(2);
const day = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");

/** Every sale line matching the Sales page's filters, every field, as CSV. */
export async function GET(req: Request): Promise<Response> {
  if (!(await currentUser())) return new Response("Sign in first.", { status: 401 });
  const f = readFilters(Object.fromEntries(new URL(req.url).searchParams));
  const rows = await saleRows(await db(), f);
  const csv = toCsv([
    ["Sold on", "Report", "Report date", "Report status", "Line", "Warehouse", "Platform", "Order ID",
     "Order ID cut off", "Listing name", "SKU", "Product", "Qty", "Bundle size", "Units", "Price",
     "Gross", "Supplier share", "Seller share", "Line status"],
    ...rows.map((r) => [
      day(r.sold_on), r.report_id, day(r.report_date), r.report_status, r.line_no, `Warehouse ${r.warehouse}`,
      r.channel ?? "", r.order_id, r.order_id_truncated ? "yes" : "", r.listing_name, r.sku ?? "", r.name ?? "",
      r.qty, r.piece_name ? r.pieces_per_sale : "", r.qty * r.pieces_per_sale, money(r.unit_price_cents),
      money(r.gross_cents), money(r.supplier_share_cents), money(r.seller_share_cents),
      r.status === "sold" ? "counted" : "waiting for review",
    ]),
  ]);
  const name = `sales-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` },
  });
}
