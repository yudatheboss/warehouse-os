import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { dollars } from "@/lib/reports/money";
import { filterQuery, readFilters, saleRows, type SaleRow } from "@/lib/sales-view";
import { bundle, pieces } from "@/lib/units";
import { CountUp, formatDate } from "../ui";
import { ProductPicker, type PickerProduct } from "../products/ProductPicker";

const CHANNEL: Record<string, string> = { tiktok: "TikTok", whatnot: "Whatnot" };
const INPUT = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-white px-3 text-base";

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
  // Sales in full; refunds and other deductions on a statement (lines with no units) are shown on their own.
  const sold = rows.filter((r) => r.qty > 0);
  const deductions = rows.filter((r) => r.qty <= 0);
  const gross = sum(sold, "gross_cents");
  const sales = sum(rows, "qty");

  const byProduct = [...group(sold, (r) => String(r.product_id ?? "none")).values()].sort(
    (a, b) => sum(b, "gross_cents") - sum(a, "gross_cents"),
  );
  const byDay = [...group(sold, (r) => (r.sold_on ? new Date(r.sold_on).toISOString().slice(0, 10) : "")).entries()]
    .filter(([d]) => d)
    .sort(([a], [b]) => b.localeCompare(a));
  const maxDay = Math.max(1, ...byDay.map(([, xs]) => sum(xs, "gross_cents")));
  const byReport = [...group(rows, (r) => String(r.report_id)).values()];
  const query = filterQuery(f);
  const filtered = query !== "";

  const active = [
    f.product ? products.find((p) => p.id === f.product)?.name ?? "One product" : "",
    f.from || f.to ? `${f.from ?? "start"} to ${f.to ?? "today"}` : "",
    f.warehouse ? `Warehouse ${f.warehouse}` : "",
    f.channel ? CHANNEL[f.channel] ?? f.channel : "",
    f.status !== "counted" ? (f.status === "waiting" ? "Waiting for review" : "Counted and waiting") : "",
  ].filter(Boolean);
  const top5 = byProduct.filter((xs) => xs[0].product_id).slice(0, 5);
  const maxTop = Math.max(1, ...top5.map((xs) => sum(xs, "gross_cents")));
  const days = byDay.slice(0, 30).reverse();

  return (
    <>
      <div className="relative z-30 mb-5">
        <div className="flex items-center gap-2">
          <h1 className="mr-auto text-2xl font-bold tracking-tight sm:text-3xl">Sales</h1>
          <details className="group">
            <summary className="press flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold hover:bg-ground group-open:border-ink">
              Filter
              {active.length > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] text-white">{active.length}</span>
              )}
            </summary>
            <form className="card absolute inset-x-0 top-full z-30 mt-2 grid grid-cols-2 gap-3 p-4 shadow-xl sm:grid-cols-4">
              <label className="col-span-2 flex flex-col gap-1 text-sm sm:col-span-4">
                <span className="text-muted">Product</span>
                <ProductPicker name="product" products={products} value={f.product} placeholder="All products" submitOnPick />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted">From</span>
                <input id="from" name="from" type="date" defaultValue={f.from ?? ""} className={INPUT} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted">To</span>
                <input id="to" name="to" type="date" defaultValue={f.to ?? ""} className={INPUT} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted">Warehouse</span>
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
                <span className="text-muted">Platform</span>
                <select id="channel" name="channel" defaultValue={f.channel} className={INPUT}>
                  <option value="">All</option>
                  <option value="whatnot">Whatnot</option>
                  <option value="tiktok">TikTok</option>
                </select>
              </label>
              <label className="col-span-2 flex flex-col gap-1 text-sm">
                <span className="text-muted">Show</span>
                <select id="status" name="status" defaultValue={f.status} className={INPUT}>
                  <option value="counted">Counted sales</option>
                  <option value="waiting">Waiting for review</option>
                  <option value="all">Both</option>
                </select>
              </label>
              <div className="col-span-2 flex items-end gap-2">
                <button className="min-h-11 flex-1 rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink/85">Apply</button>
                {filtered && (
                  <Link href="/sales" className="flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-muted hover:text-ink">
                    Clear
                  </Link>
                )}
              </div>
            </form>
          </details>
          <a
            href={`/sales/export${query ? `?${query}` : ""}`}
            className="press flex min-h-11 shrink-0 items-center rounded-full border border-line bg-white px-4 text-sm font-semibold hover:bg-ground"
          >
            Export
          </a>
        </div>
        {active.length > 0 && <p className="mt-1 text-sm text-muted">{active.join(" · ")}</p>}
      </div>

      {waiting.n > 0 && f.status === "counted" && (
        <Link href="/sales?status=waiting" className="press mb-4 flex items-center justify-between rounded-2xl bg-danger/5 px-4 py-3 text-sm">
          <span>
            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-danger" />
            {waiting.n} {waiting.n === 1 ? "report is" : "reports are"} waiting for review
          </span>
          <span className="font-semibold text-danger">Review →</span>
        </Link>
      )}


      {rows.length === 0 ? (
        <p className="card px-4 py-10 text-center text-sm text-muted">No sales match{filtered ? " these filters" : " yet"}.</p>
      ) : (
        <>
          <section className="mb-4 rounded-2xl bg-ink p-6 text-white shadow-lg shadow-ink/10">
            <div className="text-sm text-white/70">Gross sales</div>
            <div className="mt-1 text-4xl font-bold tracking-tight sm:text-5xl">
              <CountUp text={dollars(gross)} />
            </div>
            <div className="mt-1 text-sm text-white/70">
              {sales.toLocaleString()} sold · supplier share {dollars(sum(sold, "supplier_share_cents"))}
              {deductions.length > 0 && <> · refunds {dollars(-sum(deductions, "gross_cents"))}</>}
            </div>
          </section>

          {days.length > 1 && (
            <section className="card mb-4 p-5">
              <h2 className="mb-3 text-sm font-medium text-muted">By day{byDay.length > 30 ? ", last 30 with sales" : ""}</h2>
              <div className="flex h-28 items-end gap-[3px]">
                {days.map(([d, xs], i) => (
                  <span
                    key={d}
                    title={`${formatDate(d + "T12:00:00")}: ${dollars(sum(xs, "gross_cents"))}`}
                    className="animate-grow-up flex-1 rounded-sm bg-accent/70 hover:bg-accent"
                    style={{ height: `${Math.max(3, (sum(xs, "gross_cents") / maxDay) * 100)}%`, animationDelay: `${i * 15}ms` }}
                  />
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-muted">
                <span>{formatDate(days[0][0] + "T12:00:00")}</span>
                <span>{formatDate(days.at(-1)![0] + "T12:00:00")}</span>
              </div>
              <p className="mt-2 text-[11px] text-muted">A weekly statement counts on its first day.</p>
            </section>
          )}

          <section className="card mb-6 p-5">
            <h2 className="mb-4 text-sm font-medium text-muted">Top products</h2>
            <ol className="flex flex-col gap-3">
              {top5.map((xs, i) => {
                const r = xs[0];
                const g = sum(xs, "gross_cents");
                return (
                  <li key={r.product_id ?? "none"}>
                    <Link href={r.product_id ? `/sales?${filterQuery({ ...f, product: r.product_id })}` : "#"} className="group block">
                      <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate font-medium group-hover:underline">
                          <span className="mr-2 text-muted">{i + 1}</span>
                          {r.name ?? "Not linked to a product"}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">{dollars(g)}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-ground">
                        <div className="animate-grow h-full rounded-full bg-accent" style={{ width: `${(g / maxTop) * 100}%`, animationDelay: `${i * 60}ms` }} />
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>

          <details className="card mb-4 group overflow-hidden">
            <summary className="flex cursor-pointer items-center justify-between px-4 py-3.5">
              <span className="font-semibold">All products <span className="font-normal text-muted">{byProduct.length}</span></span>
              <span aria-hidden className="text-muted transition-transform group-open:rotate-90">›</span>
            </summary>
            <ul className="border-t border-line">
              {byProduct.map((xs) => {
                const r = xs[0];
                const qty = sum(xs, "qty");
                const g = sum(xs, "gross_cents");
                const sizes = r.piece_name
                  ? [...group(xs, (x) => String(x.pieces_per_sale)).entries()].map(([size, ys]) => `${sum(ys, "qty")} × ${bundle(Number(size))}`).join(", ")
                  : "";
                const units = xs.reduce((t, x) => t + x.qty * x.pieces_per_sale, 0);
                return (
                  <li key={r.product_id ?? "none"} className="border-b border-line last:border-0">
                    <Link
                      href={r.product_id ? `/sales?${filterQuery({ ...f, product: r.product_id })}` : "#"}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-ground/60"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-medium leading-snug">{r.name ?? "Not linked to a product"}</span>
                        <span className="block text-xs text-muted">
                          {[r.sku, sizes, r.piece_name ? pieces(units, { piece_name: r.piece_name, pack_size: null }) : ""].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-semibold tabular-nums">{dollars(g)}</span>
                        <span className="block text-xs text-muted">
                          {qty} sold{qty > 1 ? ` · avg ${dollars(Math.round(g / qty))}` : ""}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </details>

          <details className="card group overflow-hidden">
            <summary className="flex cursor-pointer items-center justify-between px-4 py-3.5">
              <span className="font-semibold">Reports <span className="font-normal text-muted">{byReport.length}</span></span>
              <span aria-hidden className="text-muted transition-transform group-open:rotate-90">›</span>
            </summary>
            <ul className="border-t border-line">
              {byReport.map((xs) => {
                const r = xs[0];
                return (
                  <li key={r.report_id} className="border-b border-line last:border-0">
                    <Link href={`/sales/${r.report_id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-ground/60">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{r.report_date ? formatDate(r.report_date) : `Report ${r.report_id}`}</span>
                        <span className="block text-xs text-muted">
                          Warehouse {r.warehouse} · {sum(xs, "qty")} sold
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-semibold tabular-nums">{dollars(sum(xs, "gross_cents"))}</span>
                        {r.report_status === "draft" && <span className="block text-xs font-semibold text-danger">Needs review</span>}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </details>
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
