import Link from "next/link";
import { bundle, bundles, byPiece, inPacks, pieces, type Counting } from "@/lib/units";
import { notFound } from "next/navigation";
import { canEdit, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { familyIds, productHistory, stockOfProduct, type HistoryEvent } from "@/lib/stock";
import { dollars } from "@/lib/reports/money";
import { ChannelTag, formatDate, when } from "../../ui";
import { CountUp } from "../../CountUp";

type Order = {
  id: number;
  report_id: number;
  sold_on: Date | null;
  order_id: string;
  order_id_truncated: boolean;
  channel: string | null;
  listing_name: string;
  qty: number;
  unit_price_cents: number;
  gross_cents: number;
  supplier_share_cents: number;
  seller_share_cents: number;
  number: number;
  pieces_per_sale: number;
};

const ORDERS_SHOWN = 500;

type Product = {
  id: number;
  sku: string;
  name: string;
  model_number: string;
  upc: string;
  category: string;
  supplier: string;
  piece_name: string | null;
  pack_size: number | null;
  archived_at: Date | null;
};

/* What happened, in words. New kinds (sold, returned) get a line here when
   they are built. */
function describe(e: HistoryEvent, c: Counting, sale?: { gross: number; qty: number }): string {
  // Whole-unit products read as before ("Received 20"); pods say pods.
  const n = (x: number) => (byPiece(c) ? pieces(x, c) : x.toLocaleString());
  if (e.kind === "received") {
    const state = e.processed_change > 0 ? "processed" : "unprocessed";
    const packs = e.packs && e.pack_size ? bundles(e.packs, e.pack_size) : inPacks(e.change, c);
    return `Received ${n(e.change)}${packs ? ` (${packs})` : ""} at Warehouse ${e.warehouse_number}, ${state}`;
  }
  if (e.kind === "processed") {
    return `${n(e.processed_change)} marked processed at Warehouse ${e.warehouse_number}`;
  }
  if (e.kind === "sold") {
    const qty = -e.change;
    const sales = sale && byPiece(c) ? ` in ${sale.qty.toLocaleString()} bundles` : "";
    const money = sale ? ` · ${dollars(sale.gross)}${sale.qty > 1 ? ` · avg ${dollars(Math.round(sale.gross / sale.qty))}` : ""}` : "";
    return `Sold ${n(qty)}${sales} from Warehouse ${e.warehouse_number}${money}`;
  }
  return `${e.kind} ${e.change} at Warehouse ${e.warehouse_number}`;
}

/**
 * A product's own page: where it is and everything that has ever happened to
 * it, from the delivery it arrived on to (later) every sale.
 */
export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; channel?: string; from?: string; to?: string }>;
}) {
  const edit = canEdit(await requireUser());
  const { id } = await params;
  const { saved, channel = "", from = "", to = "" } = await searchParams;
  const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const fromDate = isDate(from) ? from : null;
  const toDate = isDate(to) ? to : null;
  const pid = Number(id);
  if (!Number.isInteger(pid)) notFound();

  const sql = await db();
  const [p] = await sql<Product[]>`
    SELECT id, sku, name, model_number, upc, category, supplier, piece_name, pack_size, archived_at FROM products WHERE id = ${pid}
  `;
  if (!p) notFound();
  // A master counts every model under it; a model links up to its master.
  const fam = () => familyIds(sql, pid);
  const [master] = await sql<{ id: number; sku: string; name: string }[]>`
    SELECT m.id, m.sku, m.name FROM products c JOIN products m ON m.id = c.master_id WHERE c.id = ${pid}
  `;
  const models = await sql<{ id: number; sku: string; name: string; received: number; sold: number }[]>`
    SELECT c.id, c.sku, c.name,
           coalesce((SELECT sum(qty) FROM movements WHERE product_id = c.id AND kind = 'received'), 0)::int AS received,
           coalesce((SELECT -sum(qty) FROM movements WHERE product_id = c.id AND kind = 'sold'), 0)::int AS sold
    FROM products c WHERE c.master_id = ${pid} ORDER BY c.sku
  `;
  // Stock is kept by the master: a model's page shows the family's stock, while
  // its sold and revenue stay its own.
  const stock = await stockOfProduct(sql, master?.id ?? pid);
  const history = await productHistory(sql, pid);

  // Totals, all from movements and counted sale lines.
  const [t] = await sql<{ received: number; sold: number; revenue: number; units_sold: number }[]>`
    SELECT
      coalesce((SELECT sum(qty) FROM movements WHERE product_id IN ${fam()} AND kind = 'received'), 0)::int AS received,
      coalesce((SELECT -sum(qty) FROM movements WHERE product_id IN ${fam()} AND kind = 'sold'), 0)::int AS sold,
      coalesce((SELECT sum(gross_cents) FROM sale_lines WHERE product_id IN ${fam()} AND status = 'sold'), 0)::bigint AS revenue,
      coalesce((SELECT sum(qty) FROM sale_lines WHERE product_id IN ${fam()} AND status = 'sold'), 0)::int AS units_sold
  `;
  // Each sale event's money, by report.
  const perReport = await sql<{ report_id: number; gross: number; qty: number }[]>`
    SELECT report_id, sum(gross_cents)::bigint AS gross, sum(qty)::int AS qty FROM sale_lines
    WHERE product_id IN ${fam()} AND status = 'sold' GROUP BY report_id
  `;
  const saleOf = new Map(perReport.map((r) => [r.report_id, r]));
  // Bundles by size: supplied (delivery lines) and sold (counted sale lines).
  const supplied = byPiece(p)
    ? await sql<{ size: number; bundles: number; units: number }[]>`
        SELECT pack_size AS size, sum(packs)::int AS bundles, sum(qty)::int AS units FROM movements
        WHERE product_id IN ${fam()} AND kind = 'received' AND packs IS NOT NULL
        GROUP BY pack_size ORDER BY pack_size
      `
    : [];
  const soldBySize = byPiece(p)
    ? await sql<{ size: number; bundles: number; gross: number }[]>`
        SELECT pieces_per_sale AS size, sum(qty)::int AS bundles, sum(gross_cents)::bigint AS gross FROM sale_lines
        WHERE product_id IN ${fam()} AND status = 'sold'
        GROUP BY pieces_per_sale ORDER BY pieces_per_sale
      `
    : [];
  const names = await sql<{ example: string; reports: number; pieces_per_sale: number }[]>`
    SELECT n.example, n.pieces_per_sale, (SELECT count(DISTINCT l.report_id)::int FROM sale_lines l
                       WHERE l.listing_key = n.key AND l.status = 'sold') AS reports
    FROM listing_names n WHERE n.product_id IN ${fam()} ORDER BY n.created_at
  `;
  const orders = await sql<Order[]>`
    SELECT l.id, l.report_id, l.sold_on, l.order_id, l.order_id_truncated, l.channel, l.listing_name, l.qty,
           l.unit_price_cents, l.gross_cents, l.supplier_share_cents, l.seller_share_cents, w.number, l.pieces_per_sale
    FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id JOIN warehouses w ON w.id = r.warehouse_id
    WHERE l.product_id IN ${fam()} AND l.status = 'sold'
      AND (${channel} = '' OR l.channel = ${channel})
      AND (${fromDate}::date IS NULL OR l.sold_on >= ${fromDate}::date)
      AND (${toDate}::date IS NULL OR l.sold_on <= ${toDate}::date)
    ORDER BY l.sold_on DESC NULLS LAST, l.report_id DESC, l.line_no DESC
    LIMIT ${ORDERS_SHOWN + 1}
  `;
  const shownOrders = orders.slice(0, ORDERS_SHOWN);
  const ordersQty = shownOrders.reduce((s, o) => s + o.qty, 0);
  const ordersGross = shownOrders.reduce((s, o) => s + o.gross_cents, 0);
  const filtered = Boolean(channel || fromDate || toDate);

  // Running balance, oldest first, then shown newest first.
  const rows = history
    .reduce<(HistoryEvent & { balance: number })[]>((acc, e) => {
      const prev = acc.length ? acc[acc.length - 1].balance : 0;
      acc.push({ ...e, balance: prev + e.change });
      return acc;
    }, [])
    .reverse();
  const total = stock.reduce((t, s) => t + s.total, 0);
  const count = (n: number) => (byPiece(p) ? pieces(n, p) : n.toLocaleString());

  const facts = [
    ["Model number", p.model_number],
    ["UPC", p.upc],
    ["Category", p.category],
    ["Supplier", p.supplier],
  ].filter(([, v]) => v);

  return (
    <>
      <Link href="/products" className="mb-3 inline-block text-sm text-muted hover:text-ink">
        ← Products
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted">
            {p.sku}
            {master && (
              <>
                {" · model of "}
                <Link href={`/products/${master.id}`} className="font-semibold text-accent hover:underline">
                  {master.name}
                </Link>
              </>
            )}
          </p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl text-balance">{p.name}</h1>
          {facts.length > 0 && (
            <p className="mt-1 text-sm text-muted">{facts.map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
          )}
          {p.archived_at && <p className="mt-1 text-sm font-semibold text-muted">Archived</p>}
        </div>
        {edit && (
          <Link
            href={`/products/${p.id}/edit`}
            className="flex min-h-11 shrink-0 items-center justify-center rounded-full border border-line bg-white px-4 text-sm font-semibold hover:bg-ground"
          >
            Edit product
          </Link>
        )}
      </div>

      {models.length > 0 && (
        <section className="card mb-6 overflow-hidden">
          <h2 className="px-4 pt-4 text-sm font-medium text-muted">
            Models under this master. Stock and sales here count them all, plus sales that did not say which model.
          </h2>
          <ul className="mt-2">
            {models.map((m) => (
              <li key={m.id} className="border-t border-line">
                <Link href={`/products/${m.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-ground/60">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{m.name}</span>
                    <span className="block text-xs text-muted">{m.sku}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-muted">
                    {m.received.toLocaleString()} sent · {m.sold.toLocaleString()} sold by name
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {saved && (
        <p className="mb-4 rounded-xl bg-accent-soft px-3 py-2 text-sm text-accent">Saved.</p>
      )}

      <div className="mb-2 grid grid-cols-3 gap-3">
        {(
          [
            [master ? `On hand, all ${master.sku}` : "On hand", count(total), total < 0],
            ["Sold", count(t.sold), false],
            ["Revenue", dollars(t.revenue), false],
          ] as const
        ).map(([label, value, bad]) => (
          <div key={label} className="card min-w-0 px-3 py-3 sm:px-4">
            <div className="text-xs text-muted">{label}</div>
            <div className={`mt-0.5 text-base font-semibold tabular-nums sm:text-2xl ${bad ? "text-danger" : ""}`}>
              <CountUp text={value} />
            </div>
          </div>
        ))}
      </div>
      <p className="mb-8 px-1 text-xs text-muted">
        {[
          `${count(t.received)} received`,
          `${count(stock.reduce((n, s) => n + s.processed, 0))} processed`,
          t.units_sold > 1 ? `${byPiece(p) ? "avg per pack" : "avg sale"} ${dollars(Math.round(t.revenue / t.units_sold))}` : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>

      <section className="mb-8">
        <h2 className="mb-3 text-base font-bold">
          On hand by warehouse
        </h2>
        {stock.length === 0 ? (
          <p className="card px-4 py-6 text-center text-sm text-muted">
            None in any warehouse.
          </p>
        ) : (
          <ul className="overflow-hidden card">
            {stock.map((s) => (
              <li key={s.warehouse_id} className="flex flex-col gap-1 border-b border-line px-4 py-3 last:border-0 sm:flex-row sm:items-center sm:gap-4">
                <Link href={`/warehouses/${s.number}`} className="flex-1 font-medium hover:underline">
                  Warehouse {s.number}
                </Link>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
                  <span className="whitespace-nowrap">
                    <span className={`font-semibold ${s.processed < 0 ? "text-danger" : ""}`}>{s.processed.toLocaleString()}</span>{" "}
                    <span className="text-muted">processed</span>
                  </span>
                  <span className="whitespace-nowrap">
                    <span className="font-semibold">{s.unprocessed.toLocaleString()}</span>{" "}
                    <span className="text-muted">unprocessed</span>
                  </span>
                  <span className="whitespace-nowrap">
                    <span className="font-bold">{s.total.toLocaleString()}</span>{" "}
                    <span className="text-muted">{byPiece(p) ? `${p.piece_name}s on hand` : "on hand"}</span>
                  </span>
                  {inPacks(s.total, p) && <span className="w-full text-muted">{inPacks(s.total, p)}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {byPiece(p) && (supplied.length > 0 || soldBySize.length > 0) && (
        <section className="mb-8">
          <h2 className="mb-3 text-base font-bold">Bundles</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <ul className="overflow-hidden card text-sm">
              <li className="border-b border-line bg-ground px-4 py-2 text-xs font-semibold uppercase tracking-wider text-muted">
                Supplied
              </li>
              {supplied.length === 0 && <li className="px-4 py-2 text-muted">None yet</li>}
              {supplied.map((b) => (
                <li key={b.size} className="flex justify-between gap-4 border-b border-line px-4 py-2 last:border-0">
                  <b>{bundles(b.bundles, b.size)}</b>
                  <span className="text-muted">{pieces(b.units, p)}</span>
                </li>
              ))}
            </ul>
            <ul className="overflow-hidden card text-sm">
              <li className="border-b border-line bg-ground px-4 py-2 text-xs font-semibold uppercase tracking-wider text-muted">
                Sold
              </li>
              {soldBySize.length === 0 && <li className="px-4 py-2 text-muted">None yet</li>}
              {soldBySize.map((b) => (
                <li key={b.size} className="flex flex-col border-b border-line px-4 py-2 last:border-0">
                  <span className="flex justify-between gap-4">
                    <b>{bundles(b.bundles, b.size)}</b>
                    <span className="text-muted">{pieces(b.bundles * b.size, p)}</span>
                  </span>
                  <span className="text-muted">
                    {dollars(Math.round(b.gross / b.bundles))} per pack ·{" "}
                    {dollars(Math.round(b.gross / (b.bundles * b.size)))} per {p.piece_name}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {names.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-base font-bold">Sells under</h2>
          <ul className="overflow-hidden card text-sm">
            {names.map((n) => (
              <li key={n.example} className="flex justify-between gap-4 border-b border-line px-4 py-2 last:border-0">
                <span>
                  &ldquo;{n.example}&rdquo;
                  {byPiece(p) && <b> · {bundle(n.pieces_per_sale)}</b>}
                </span>
                <span className="shrink-0 text-muted">
                  {n.reports} {n.reports === 1 ? "report" : "reports"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mb-8">
        <h2 className="mb-3 text-base font-bold">History</h2>
        {rows.length === 0 ? (
          <p className="card px-4 py-6 text-center text-sm text-muted">
            Nothing has happened to this product yet.
          </p>
        ) : (
          <ol className="overflow-hidden card">
            {rows.map((e) => (
              <li key={e.event_id} className="flex items-start gap-4 border-b border-line px-4 py-3 last:border-0">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">{describe(e, p, e.report_id ? saleOf.get(e.report_id) : undefined)}</p>
                  <p className="text-muted">
                    {when(e.at)}
                    {e.who ? ` · ${e.who}` : ""}
                    {e.report_id && (
                      <>
                        {" · "}
                        <Link href={`/sales/${e.report_id}`} className="font-semibold text-accent hover:underline">
                          Sales report
                        </Link>
                      </>
                    )}
                    {e.delivery_id && (
                      <>
                        {" · "}
                        <Link href={`/deliveries/${e.delivery_id}`} className="font-semibold text-accent hover:underline">
                          {e.reference ? `Delivery ${e.reference}` : "Delivery"}
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <div className="shrink-0 text-right text-sm tabular-nums">
                  {/* Processing moves units between piles; the total does not change. */}
                  <p className={`font-semibold ${e.change > 0 ? "text-accent" : e.change < 0 ? "text-danger" : "text-muted"}`}>
                    {e.change === 0 ? "No change" : `${e.change > 0 ? "+" : ""}${e.change.toLocaleString()}`}
                  </p>
                  {/* A model's own running total means nothing: its stock is the master's. */}
                  {!master && <p className="text-muted">{e.balance.toLocaleString()} total</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section id="orders">
        <h2 className="mb-1 text-base font-bold">Orders</h2>
        <p className="mb-3 text-sm text-muted">
          Every sale{filtered ? " matching the filter" : ""}: {ordersQty.toLocaleString()} {byPiece(p) ? "bundles" : "units"} ·{" "}
          {dollars(ordersGross)}
          {ordersQty > 1 ? ` · avg ${dollars(Math.round(ordersGross / ordersQty))}` : ""}
        </p>
        <form action={`/products/${p.id}#orders`} className="mb-3 flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Channel</span>
            <select id="channel" name="channel" defaultValue={channel} className="min-h-11 rounded-full border border-line bg-white px-3">
              <option value="">All</option>
              <option value="tiktok">TikTok</option>
              <option value="whatnot">Whatnot</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">From</span>
            <input id="from" name="from" type="date" defaultValue={fromDate ?? ""} className="min-h-11 rounded-full border border-line bg-white px-3" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">To</span>
            <input id="to" name="to" type="date" defaultValue={toDate ?? ""} className="min-h-11 rounded-full border border-line bg-white px-3" />
          </label>
          <button className="min-h-11 rounded-full border border-line bg-white px-4 font-semibold hover:bg-ground">Filter</button>
          {filtered && (
            <Link href={`/products/${p.id}#orders`} className="min-h-11 px-2 py-3 font-semibold text-accent hover:underline">
              Clear
            </Link>
          )}
        </form>
        {shownOrders.length === 0 ? (
          <p className="card px-4 py-6 text-center text-sm text-muted">
            No sales{filtered ? " match the filter" : " yet"}.
          </p>
        ) : (
          <div className="overflow-x-auto card">
            <table className="w-full min-w-[1040px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Order</th>
                  <th className="px-3 py-2">Channel</th>
                  <th className="px-3 py-2">Listed as</th>
                  <th className="px-3 py-2">From</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Sold</th>
                  <th className="px-3 py-2 text-right">Supplier</th>
                  <th className="px-3 py-2 text-right">Seller</th>
                </tr>
              </thead>
              <tbody>
                {shownOrders.map((o) => (
                  <tr key={o.id} className="border-b border-line last:border-0">
                    <td className="whitespace-nowrap px-3 py-2">
                      <Link href={`/sales/${o.report_id}`} className="hover:underline">
                        {o.sold_on ? formatDate(o.sold_on) : ""}
                      </Link>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">
                      {o.order_id}
                      {o.order_id_truncated ? "…" : ""}
                    </td>
                    <td className="px-3 py-2"><ChannelTag channel={o.channel} /></td>
                    <td className="min-w-64 px-3 py-2">{o.listing_name}</td>
                    <td className="whitespace-nowrap px-3 py-2">W{o.number}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {o.qty}
                      {byPiece(p) && <span className="block text-xs text-muted">{bundle(o.pieces_per_sale)}</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{dollars(o.unit_price_cents)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{dollars(o.supplier_share_cents)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{dollars(o.seller_share_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {orders.length > ORDERS_SHOWN && (
          <p className="mt-2 text-sm text-muted">Showing the newest {ORDERS_SHOWN}. Narrow the dates to see older ones.</p>
        )}
      </section>
    </>
  );
}
