import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { dollars } from "@/lib/reports/money";
import { filterQuery, readFilters, saleRows, type SaleRow } from "@/lib/sales-view";
import { softwareOf, waitingByWarehouse } from "@/lib/sales";
import { parties } from "@/lib/companies";
import { bundle, pieces } from "@/lib/units";
import { CHANNELS, CountUp, formatDate } from "../ui";
import { spanLabel, splitCents, spreadDays } from "@/lib/spread";
import { Choices, FilterSheet } from "../FilterSheet";
import { ProductPicker, type PickerProduct } from "../products/ProductPicker";

const CHANNEL: Record<string, string> = { tiktok: "TikTok", whatnot: "Whatnot" };
// The chart's stack order, bottom up: each channel in its own color, then anything with no channel.
const SEGMENTS = [
  ...Object.entries(CHANNELS).map(([key, c]) => ({ key, label: c.label, bar: c.bar })),
  { key: "other", label: "Not stated", bar: "bg-ink/30" },
];
const channelKey = (c: string | null) => (c && CHANNELS[c] ? c : "other");
const INPUT = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-white px-3 text-base";

/**
 * Every sale, from every report, through one set of filters. View only:
 * reports are uploaded from the warehouse their stock came off. The totals,
 * the breakdowns and the export all read the same lines.
 */
export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireUser();
  const q = await searchParams;
  const f = readFilters(q);
  const sql = await db();
  const rows = await saleRows(sql, f);
  const products = await sql<PickerProduct[]>`
    SELECT id, sku, name, model_number, category, piece_name, (SELECT m.sku FROM products m WHERE m.id = products.master_id) AS master_sku, EXISTS (SELECT 1 FROM products c WHERE c.master_id = products.id) AS has_models FROM products WHERE archived_at IS NULL ORDER BY lower(name)
  `;
  const warehouses = await sql<{ number: number }[]>`SELECT number FROM warehouses ORDER BY number`;
  const waiting = await waitingByWarehouse(sql);
  const { seller } = await parties(sql, me.company_id);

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
  // For the chart only: a statement covering several days is spread evenly over its working days.
  const dayOf = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");
  const chartRows: (SaleRow & { spread?: string })[] = sold.flatMap((r) => {
    const day = dayOf(r.sold_on);
    const spreadOver = day && r.period_end && day === dayOf(r.report_date) ? spreadDays(day, r.period_end) : [day];
    if (spreadOver.length < 2) return [r];
    const parts = splitCents(Number(r.gross_cents), spreadOver.length);
    const span = spanLabel(day, r.period_end!);
    return spreadOver.map((d, i) => ({ ...r, sold_on: new Date(`${d}T00:00:00Z`), gross_cents: parts[i], spread: span }));
  });
  const byDay = [...group(chartRows, (r) => dayOf(r.sold_on)).entries()]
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
      <div className="mb-5">
        <div className="flex items-center gap-2">
          <h1 className="mr-auto text-2xl font-bold tracking-tight sm:text-3xl">Sales</h1>
          <FilterSheet count={active.length} title="Filter sales">
            <form className="flex flex-col gap-5">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-muted">Product</span>
                <ProductPicker name="product" products={products} value={f.product} placeholder="All products" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-muted">From</span>
                  <input name="from" type="date" defaultValue={f.from ?? ""} className={INPUT} />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-muted">To</span>
                  <input name="to" type="date" defaultValue={f.to ?? ""} className={INPUT} />
                </label>
              </div>
              <div className="flex flex-col gap-2 text-sm">
                <span className="font-medium text-muted">Platform</span>
                <Choices name="channel" value={f.channel} options={[["", "All"], ["whatnot", "Whatnot"], ["tiktok", "TikTok"]]} />
              </div>
              <div className="flex flex-col gap-2 text-sm">
                <span className="font-medium text-muted">Warehouse</span>
                <Choices
                  name="warehouse"
                  value={f.warehouse ? String(f.warehouse) : ""}
                  options={[["", "All"], ...warehouses.map((w): [string, string] => [String(w.number), `Warehouse ${w.number}`])]}
                />
              </div>
              <div className="flex flex-col gap-2 text-sm">
                <span className="font-medium text-muted">Show</span>
                <Choices name="status" value={f.status} options={[["counted", "Counted"], ["waiting", "Waiting for review"], ["all", "Both"]]} />
              </div>
              <div className="flex gap-2">
                <button className="press min-h-12 flex-1 rounded-full bg-ink px-5 text-base font-semibold text-white hover:bg-ink/85">Show results</button>
                {filtered && (
                  <Link href="/sales" className="flex min-h-12 items-center rounded-full px-4 text-sm font-semibold text-muted hover:text-ink">
                    Clear
                  </Link>
                )}
              </div>
            </form>
          </FilterSheet>
          <a
            href={`/sales/export${query ? `?${query}` : ""}`}
            className="press flex min-h-11 shrink-0 items-center rounded-full border border-line bg-white px-4 text-sm font-semibold hover:bg-ground"
          >
            Export
          </a>
        </div>
        {active.length > 0 && <p className="mt-1 text-sm text-muted">{active.join(" · ")}</p>}
      </div>

      {waiting.length > 0 && f.status === "counted" && (
        <div className="mb-4 flex flex-col gap-2">
          {waiting.map((w) => (
            <Link key={`${w.number}-${w.pushed}`} href={w.href} className="press flex items-center justify-between gap-3 rounded-2xl bg-danger/5 px-4 py-3 text-sm">
              <span>
                <span className="mr-2 inline-block h-2 w-2 rounded-full bg-danger" />
                {w.n} {w.n === 1 ? "report" : "reports"} {w.pushed ? `sent by ${softwareOf(seller?.name)}` : "uploaded"}, waiting for review in Warehouse {w.number}
              </span>
              <span className="shrink-0 font-semibold text-danger">Review →</span>
            </Link>
          ))}
        </div>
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
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <h2 className="text-sm font-medium text-muted">By day{byDay.length > 30 ? ", last 30 with sales" : ""}</h2>
                <span className="flex gap-3 text-xs text-muted">
                  {SEGMENTS.map((s) => (
                    <span key={s.key}>
                      <span className={`mr-1 inline-block h-2 w-2 rounded-full ${s.bar}`} />
                      {s.label}
                    </span>
                  ))}
                </span>
              </div>
              {/* Hovering a bar (or tapping it on a phone) shows its day and amount in our own label. */}
              <div className="mt-8 flex h-28 items-end gap-[3px]">
                {days.map(([d, xs], i) => {
                  const g = sum(xs, "gross_cents");
                  const h = Math.max(3, (g / maxDay) * 100);
                  // The bar stacks by channel, bottom up, in each channel's own color.
                  const parts = SEGMENTS.map((s) => ({ ...s, cents: sum(xs.filter((x) => channelKey(x.channel) === s.key), "gross_cents") })).filter((p) => p.cents > 0);
                  // Labels near either edge hang inward so they never leave the card.
                  const align = i < days.length / 4 ? "left-0" : i > (days.length * 3) / 4 ? "right-0" : "left-1/2 -translate-x-1/2";
                  // A day made only of a spread statement is drawn lighter: it is an even share, not that day's own sales.
                  const spans = [...new Set(xs.map((x) => x.spread).filter(Boolean))];
                  const estimated = xs.every((x) => x.spread);
                  return (
                    <span key={d} tabIndex={0} className="group relative flex h-full flex-1 items-end outline-none" aria-label={`${formatDate(d + "T12:00:00")}: ${dollars(g)}`}>
                      <span
                        className={`animate-grow-up flex w-full flex-col-reverse overflow-hidden rounded-sm group-hover:opacity-100 group-focus:opacity-100 ${estimated ? "opacity-35" : "opacity-75"}`}
                        style={{ height: `${h}%`, animationDelay: `${i * 15}ms` }}
                      >
                        {parts.map((p) => (
                          <span key={p.key} className={`block w-full ${p.bar}`} style={{ height: `${(p.cents / g) * 100}%` }} />
                        ))}
                      </span>
                      <span
                        className={`pointer-events-none absolute z-10 mb-1.5 hidden whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-lg group-hover:block group-focus:block ${align}`}
                        style={{ bottom: `${h}%` }}
                      >
                        <span className="block font-semibold tabular-nums">{dollars(g)}</span>
                        <span className="block text-white/70">{formatDate(d + "T12:00:00")}</span>
                        {parts.length > 1 &&
                          parts.map((p) => (
                            <span key={p.key} className="mt-0.5 block tabular-nums text-white/80">
                              <span className={`mr-1 inline-block h-2 w-2 rounded-full ${p.bar}`} />
                              {p.label} {dollars(p.cents)}
                            </span>
                          ))}
                        {spans.map((s) => (
                          <span key={s} className="mt-0.5 block text-white/70">
                            Part of the {s} statement, spread evenly
                          </span>
                        ))}
                      </span>
                    </span>
                  );
                })}
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-muted">
                <span>{formatDate(days[0][0] + "T12:00:00")}</span>
                <span>{formatDate(days.at(-1)![0] + "T12:00:00")}</span>
              </div>
              <p className="mt-2 text-[11px] text-muted">A statement covering several days is spread evenly over its working days and drawn lighter.</p>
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
