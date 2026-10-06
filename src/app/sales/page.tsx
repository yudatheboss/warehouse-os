import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { dollars } from "@/lib/reports/money";
import { filterQuery, readFilters, saleRows, type SaleRow } from "@/lib/sales-view";
import { bundle, pieces } from "@/lib/units";
import { PageTitle, formatDate } from "../ui";
import { ProductPicker, type PickerProduct } from "../products/ProductPicker";

const CHANNEL: Record<string, string> = { tiktok: "TikTok", whatnot: "Whatnot" };
const INPUT = "min-h-11 rounded-md border border-line bg-white px-3 text-base";

/**
 * Every sale, from every report, through one set of filters. View only:
 * reports are uploaded from the warehouse their stock came off. The totals,
 * the breakdowns and the export all read the same lines.
 */
export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser();
  const q = await searchParams;
  const f = readFilters(q);
  const sql = await db();
  const rows = await saleRows(sql, f);
  const products = await sql<PickerProduct[]>`
    SELECT id, sku, name, model_number, category, piece_name FROM products WHERE archived_at IS NULL ORDER BY lower(name)
  `;
  const warehouses = await sql<{ number: number }[]>`SELECT number FROM warehouses ORDER BY number`;
  const [waiting] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM sales_reports WHERE status = 'draft'`;

  const sum = (xs: SaleRow[], k: "gross_cents" | "supplier_share_cents" | "seller_share_cents" | "qty") =>
    xs.reduce((t, r) => t + Number(r[k]), 0);
  const gross = sum(rows, "gross_cents");
  const sales = sum(rows, "qty");
  const orders = new Set(rows.map((r) => r.order_id || `line-${r.id}`)).size;

  const byChannel = group(rows, (r) => r.channel ?? "unknown");
  const byProduct = [...group(rows, (r) => String(r.product_id ?? "none")).values()].sort(
    (a, b) => sum(b, "gross_cents") - sum(a, "gross_cents"),
  );
  const byDay = [...group(rows, (r) => (r.sold_on ? new Date(r.sold_on).toISOString().slice(0, 10) : "")).entries()]
    .filter(([d]) => d)
    .sort(([a], [b]) => b.localeCompare(a));
  const maxDay = Math.max(1, ...byDay.map(([, xs]) => sum(xs, "gross_cents")));
  const byReport = [...group(rows, (r) => String(r.report_id)).values()];
  const query = filterQuery(f);
  const filtered = query !== "";

  return (
    <>
      <PageTitle sub="Every sale from every report. Reports are uploaded from the warehouse the stock came off.">
        Sales
      </PageTitle>

      {waiting.n > 0 && f.status === "counted" && (
        <p className="mb-4 rounded-md border border-line bg-white px-3 py-2 text-sm">
          {waiting.n} {waiting.n === 1 ? "report is" : "reports are"} waiting for review and not counted below.{" "}
          <Link href="/sales?status=waiting" className="font-semibold text-accent hover:underline">
            See {waiting.n === 1 ? "it" : "them"}
          </Link>
        </p>
      )}

      <form className="mb-6 grid grid-cols-2 gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-6">
        <label className="col-span-2 flex flex-col gap-1 text-sm sm:col-span-6">
          <span className="font-semibold">Product</span>
          <ProductPicker name="product" products={products} value={f.product} placeholder="All products" submitOnPick />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">From</span>
          <input id="from" name="from" type="date" defaultValue={f.from ?? ""} className={INPUT} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">To</span>
          <input id="to" name="to" type="date" defaultValue={f.to ?? ""} className={INPUT} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Warehouse</span>
          <select id="warehouse" name="warehouse" defaultValue={f.warehouse ?? ""} className={INPUT}>
            <option value="">All</option>
            {warehouses.map((w) => (
              <option key={w.number} value={w.number}>
                Warehouse {w.number}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Platform</span>
          <select id="channel" name="channel" defaultValue={f.channel} className={INPUT}>
            <option value="">All</option>
            <option value="whatnot">Whatnot</option>
            <option value="tiktok">TikTok</option>
          </select>
        </label>
        <label className="col-span-2 flex flex-col gap-1 text-sm">
          <span className="font-semibold">Show</span>
          <select id="status" name="status" defaultValue={f.status} className={INPUT}>
            <option value="counted">Counted sales</option>
            <option value="waiting">Waiting for review</option>
            <option value="all">Both</option>
          </select>
        </label>
        <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-6">
          <button className="min-h-11 rounded-md bg-accent px-4 text-sm font-semibold text-white hover:bg-accent/90">
            Apply
          </button>
          {filtered && (
            <Link href="/sales" className="min-h-11 px-2 py-3 text-sm font-semibold text-accent hover:underline">
              Clear filters
            </Link>
          )}
          <a
            href={`/sales/export${query ? `?${query}` : ""}`}
            className="ml-auto flex min-h-11 items-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-ground"
          >
            Export {rows.length.toLocaleString()} lines
          </a>
        </div>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">
          No sales match{filtered ? " these filters" : " yet"}.
        </p>
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Tile label="Gross" value={dollars(gross)} strong />
            <Tile label="Supplier share" value={dollars(sum(rows, "supplier_share_cents"))} />
            <Tile label="Seller share" value={dollars(sum(rows, "seller_share_cents"))} />
            <Tile label="Sold" value={sales.toLocaleString()} />
            <Tile label="Orders" value={orders.toLocaleString()} />
            <Tile label="Avg sale" value={dollars(sales ? Math.round(gross / sales) : 0)} />
          </div>
          <p className="mb-8 text-sm text-muted">
            {[...byChannel.entries()]
              .map(([c, xs]) => `${CHANNEL[c] ?? "Unknown"} ${dollars(sum(xs, "gross_cents"))} (${sum(xs, "qty")})`)
              .join(" · ")}
          </p>

          <section className="mb-8">
            <h2 className="mb-3 text-base font-bold">By product</h2>
            <ul className="overflow-hidden rounded-lg border border-line bg-white">
              {byProduct.map((xs) => {
                const r = xs[0];
                const qty = sum(xs, "qty");
                const g = sum(xs, "gross_cents");
                const sizes = r.piece_name
                  ? [...group(xs, (x) => String(x.pieces_per_sale)).entries()]
                      .map(([size, ys]) => `${sum(ys, "qty")} × ${bundle(Number(size))}`)
                      .join(", ")
                  : "";
                const units = xs.reduce((t, x) => t + x.qty * x.pieces_per_sale, 0);
                return (
                  <li key={r.product_id ?? "none"} className="border-b border-line last:border-0">
                    <Link
                      href={r.product_id ? `/sales?${filterQuery({ ...f, product: r.product_id })}` : "#"}
                      className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 hover:bg-ground"
                    >
                      <span className="min-w-0">
                        <span className="block font-semibold">{r.name ?? "Not matched yet"}</span>
                        <span className="block text-xs text-muted">
                          {[r.sku, sizes, r.piece_name ? pieces(units, { piece_name: r.piece_name, pack_size: null }) : ""].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="text-sm tabular-nums">
                        <b>{qty}</b> sold · {dollars(g)}{qty > 1 ? ` · avg ${dollars(Math.round(g / qty))}` : ""}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          {byDay.length > 1 && (
            <section className="mb-8">
              <h2 className="mb-3 text-base font-bold">By day</h2>
              <ul className="rounded-lg border border-line bg-white px-4 py-3">
                {byDay.map(([d, xs]) => {
                  const g = sum(xs, "gross_cents");
                  return (
                    <li key={d} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3 py-1 text-sm">
                      <span className="text-muted">{formatDate(d + "T12:00:00")}</span>
                      <span className="h-3 rounded-sm bg-accent" style={{ width: `${Math.max(2, (g / maxDay) * 100)}%` }} />
                      <span className="tabular-nums">
                        {dollars(g)} <span className="text-muted">({sum(xs, "qty")})</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section>
            <h2 className="mb-3 text-base font-bold">Reports</h2>
            <ul className="overflow-hidden rounded-lg border border-line bg-white">
              {byReport.map((xs) => {
                const r = xs[0];
                return (
                  <li key={r.report_id} className="border-b border-line last:border-0">
                    <Link href={`/sales/${r.report_id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-3 hover:bg-ground">
                      <span className="font-medium">
                        {r.report_date ? formatDate(r.report_date) : `Report ${r.report_id}`}
                        <span className="text-sm font-normal text-muted"> · Warehouse {r.warehouse}</span>
                      </span>
                      <span className="text-sm tabular-nums">
                        {sum(xs, "qty")} sold · {dollars(sum(xs, "gross_cents"))}{" "}
                        <span className={r.report_status === "draft" ? "font-semibold text-danger" : "text-accent"}>
                          · {r.report_status === "draft" ? "Needs review" : "Counted"}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

function group<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return m;
}

function Tile({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`min-w-0 rounded-lg border px-3 py-3 ${strong ? "border-accent bg-accent-soft" : "border-line bg-white"}`}>
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="mt-1 truncate text-lg font-bold tabular-nums">{value}</div>
    </div>
  );
}
