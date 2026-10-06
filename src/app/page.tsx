import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { ledger, totals } from "@/lib/ledger";
import { dollars } from "@/lib/reports/money";
import { CountUp, formatDate } from "./ui";
import { pieces } from "@/lib/units";

const DAYS = 30;

/**
 * Home: the money across the top (balance due, paid this month, last payment,
 * last statement), three tiles under it (sales, stock, what needs a person),
 * then the best sellers and the latest events. Every block is a door to the
 * page behind it.
 */
export default async function Home() {
  const me = await requireUser();
  const sql = await db();
  const { seller, supplier } = await parties(sql, me.company_id);

  const entries = seller && supplier ? await ledger(sql, seller, supplier) : [];
  const t = totals(entries);
  const lastPay = entries.filter((e) => e.kind === "payment").at(-1);

  // Sales by day, the same 30 days as the total above them, newest last.
  const days = await sql<{ d: number; gross: number }[]>`
    SELECT (current_date - l.sold_on)::int AS d, sum(l.gross_cents)::bigint AS gross
    FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id
    WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0 AND l.sold_on > current_date - ${DAYS}::int
    GROUP BY 1
  `;
  const bars = Array.from({ length: DAYS }, (_, i) => Number(days.find((x) => x.d === DAYS - 1 - i)?.gross ?? 0));
  const month = await sql<{ gross: number; n: number }[]>`
    SELECT coalesce(sum(l.gross_cents), 0)::bigint AS gross, coalesce(sum(l.qty), 0)::int AS n
    FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id
    WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0 AND l.sold_on > current_date - 30
  `;

  const [stock] = await sql<{ ready: number; waiting: number; products: number }[]>`
    SELECT coalesce(sum(s.ready) FILTER (WHERE s.total > 0), 0)::int AS ready,
           coalesce(sum(s.waiting) FILTER (WHERE s.total > 0), 0)::int AS waiting,
           count(*) FILTER (WHERE s.total > 0)::int AS products
    FROM (
      SELECT m.product_id,
             sum(m.qty) FILTER (WHERE m.state = 'processed') AS ready,
             sum(m.qty) FILTER (WHERE m.state = 'unprocessed') AS waiting,
             sum(m.qty) AS total
      FROM movements m JOIN products p ON p.id = m.product_id
      WHERE p.piece_name IS NULL
      GROUP BY m.product_id
    ) s
  `;
  const inStock = stock.ready + stock.waiting;

  const [att] = await sql<{ drafts: number; below: number; unlinked: number }[]>`
    SELECT (SELECT count(*) FROM sales_reports WHERE status = 'draft')::int AS drafts,
           (SELECT count(*) FROM (SELECT coalesce(x.master_id, x.id) FROM movements m JOIN products x ON x.id = m.product_id
             GROUP BY 1 HAVING sum(m.qty) < 0) z)::int AS below,
           (SELECT count(DISTINCT l.listing_key) FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id
             WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0 AND l.product_id IS NULL)::int AS unlinked
  `;
  // [how many, what, where to fix it]
  const todo: [number, string, string][] = [];
  if (att.unlinked) todo.push([att.unlinked, `sold ${att.unlinked === 1 ? "item is" : "items are"} not linked to a product`, "/sales/unlinked"]);
  if (att.drafts) todo.push([att.drafts, `sales ${att.drafts === 1 ? "report" : "reports"} to review`, "/sales?status=waiting"]);
  if (att.below) todo.push([att.below, `${att.below === 1 ? "product" : "products"} below zero`, "/products"]);
  if (!seller || !supplier) todo.push([1, "set which company supplies and which sells", "/people#companies"]);

  // Sales against the 30 days before, for the arrow.
  const [prior] = await sql<{ gross: number }[]>`
    SELECT coalesce(sum(l.gross_cents), 0)::bigint AS gross
    FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id
    WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0
      AND l.sold_on > current_date - 60 AND l.sold_on <= current_date - 30
  `;
  const gross30 = Number(month[0].gross);
  const change = Number(prior.gross) ? Math.round(((gross30 - Number(prior.gross)) / Number(prior.gross)) * 100) : null;

  // Best sellers: by master, units in pieces, and how long what is on hand lasts at this pace.
  const best = await sql<{ id: number; name: string; piece_name: string | null; pack_size: number | null; sold: number; gross: number; on_hand: number }[]>`
    SELECT p.id, p.name, p.piece_name, p.pack_size, s.sold, s.gross,
           coalesce((SELECT sum(m.qty) FROM movements m JOIN products x ON x.id = m.product_id
                     WHERE coalesce(x.master_id, x.id) = p.id), 0)::int AS on_hand
    FROM (
      SELECT coalesce(x.master_id, x.id) AS root, sum(l.qty * l.pieces_per_sale)::int AS sold, sum(l.gross_cents)::bigint AS gross
      FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id JOIN products x ON x.id = l.product_id
      WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0 AND l.sold_on > current_date - 30
      GROUP BY 1
    ) s JOIN products p ON p.id = s.root
    ORDER BY s.gross DESC LIMIT 5
  `;

  // What just happened: the ledger's newest entries and the newest deliveries.
  const deliveries = await sql<{ id: number; on: Date; reference: string; units: number }[]>`
    SELECT d.id, d.received_on AS on, d.reference, coalesce(sum(m.qty), 0)::int AS units
    FROM deliveries d LEFT JOIN movements m ON m.delivery_id = d.id
    GROUP BY d.id ORDER BY d.received_on DESC, d.id DESC LIMIT 6
  `;
  type Event = { on: Date; what: string; detail: string; amount: string; href: string };
  const events: Event[] = [
    ...entries.slice(-8).map((e): Event => {
      const amount = Math.abs(Number(e.kind === "report" ? e.gross : e.amount));
      if (e.kind === "report") return { on: e.on, what: "Sales statement", detail: e.period_to ? `to ${formatDate(e.period_to)}` : "", amount: dollars(amount), href: `/sales/${e.id}` };
      if (e.kind === "refund") return { on: e.on, what: "Refund", detail: e.reason, amount: dollars(-Number(e.gross)), href: `/balance/refunds/${e.id}` };
      return { on: e.on, what: e.kind === "payment" ? "Payment" : e.reason.split(" · ")[0] || "Entry", detail: `${e.from_name} → ${e.to_name}`, amount: dollars(Number(e.full) || amount), href: `/balance/payments/${e.id}` };
    }),
    ...deliveries.map((d): Event => ({ on: d.on, what: "Delivery", detail: d.reference, amount: `${d.units.toLocaleString()} units`, href: `/deliveries/${d.id}` })),
  ]
    .sort((a, b) => new Date(b.on).getTime() - new Date(a.on).getTime())
    .slice(0, 6);

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  const paidThisMonth = entries
    .filter((e) => e.kind === "payment" && new Date(e.on).toISOString().slice(0, 7) === monthStart.toISOString().slice(0, 7))
    .reduce((t, e) => t - Number(e.amount), 0);
  const lastStatement = entries.filter((e) => e.kind === "report").at(-1);

  const max = Math.max(1, ...bars);
  const first = me.name.split(" ")[0];

  return (
    <>
      <div className="mb-6">
        <p className="text-sm text-muted">{greeting()},</p>
        <h1 className="text-2xl font-bold tracking-tight capitalize sm:text-3xl">{first}</h1>
      </div>

      <Link href="/balance" className="press group mb-4 block rounded-2xl bg-ink p-5 text-white shadow-lg shadow-ink/10 sm:p-6">
        <div className="mb-3 flex items-center justify-between text-sm font-medium text-white/70">
          Balance due
          <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
        </div>
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <div className={`text-4xl font-bold tracking-tight sm:text-5xl ${t.due < 0 ? "text-red-300" : ""}`}>
              <CountUp text={dollars(t.due)} />
            </div>
            <p className="mt-1 text-sm text-white/70">
              {seller && supplier ? `${seller.name} owes ${supplier.name}` : "Set up the companies on People"}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-4 text-sm md:gap-8">
            <Fact label="Paid this month" value={dollars(paidThisMonth)} />
            <Fact label="Last payment" value={lastPay ? dollars(Math.abs(Number(lastPay.amount))) : "None"} sub={lastPay ? formatDate(lastPay.on) : ""} />
            <Fact
              label="Last statement"
              value={lastStatement ? dollars(Number(lastStatement.amount)) : "None"}
              sub={lastStatement ? formatDate(lastStatement.on) : ""}
            />
          </dl>
        </div>
      </Link>

      <div className="mb-4 grid gap-4 md:grid-cols-3">
        <Tile href="/sales" label="Sales, last 30 days">
          <div className="text-3xl font-bold tracking-tight">
            <CountUp text={dollars(gross30)} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {Number(month[0].n).toLocaleString()} sold
            {change !== null && (
              <span className={`ml-2 font-semibold ${change >= 0 ? "text-accent" : "text-danger"}`}>
                {change >= 0 ? "▲" : "▼"} {Math.abs(change)}%
              </span>
            )}
          </p>
          <div className="mt-4 flex h-12 items-end gap-[2px]" aria-label="Sales per day, last 30 days">
            {bars.map((b, i) => (
              <span
                key={i}
                className={`animate-grow-up flex-1 rounded-sm ${i === bars.length - 1 ? "bg-accent" : "bg-accent/30"}`}
                style={{ height: `${Math.max(4, (b / max) * 100)}%`, animationDelay: `${i * 12}ms` }}
              />
            ))}
          </div>
        </Tile>

        <Tile href="/warehouses" label="In stock">
          <div className="text-3xl font-bold tracking-tight">
            <CountUp text={inStock.toLocaleString()} />
          </div>
          <p className="mt-1 text-sm text-muted">units of {stock.products} products</p>
          <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-ground">
            <span className="animate-grow bg-accent" style={{ width: `${inStock ? (stock.ready / inStock) * 100 : 0}%` }} />
            <span className="animate-grow bg-amber-400" style={{ width: `${inStock ? (stock.waiting / inStock) * 100 : 0}%` }} />
          </div>
          <p className="mt-2 flex gap-4 text-xs text-muted">
            <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-accent" />{stock.ready.toLocaleString()} ready</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400" />{stock.waiting.toLocaleString()} waiting</span>
          </p>
        </Tile>

        <Tile href={todo[0]?.[2] ?? "/warehouses"} label="Needs attention">
          {todo.length === 0 ? (
            <>
              <div className="text-3xl font-bold tracking-tight text-accent">All clear</div>
              <p className="mt-1 text-sm text-muted">Nothing is waiting on anyone.</p>
            </>
          ) : (
            <>
              <div className="text-3xl font-bold tracking-tight">
                <CountUp text={String(todo.reduce((n, x) => n + x[0], 0))} />
              </div>
              <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                {todo.map(([n, text]) => (
                  <li key={text} className="flex items-start gap-2">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-danger" />
                    <span>
                      {n} {text}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Tile>
      </div>

      <div className="grid items-start gap-4 md:grid-cols-2">
        <section className="card overflow-hidden">
          <header className="flex items-center justify-between px-5 pb-2 pt-5 text-sm font-medium text-muted">
            Best sellers, last 30 days
            <Link href="/products" className="font-semibold text-accent hover:underline">All products</Link>
          </header>
          {best.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-muted">No sales in the last 30 days.</p>
          ) : (
            <ol>
              {best.map((b, i) => {
                const perDay = b.sold / 30;
                const days = b.on_hand <= 0 ? 0 : perDay ? Math.round(b.on_hand / perDay) : null;
                return (
                  <li key={b.id}>
                    <Link href={`/products/${b.id}`} className="flex items-center gap-3 border-t border-line px-5 py-3 hover:bg-ground/60">
                      <span className="w-4 shrink-0 text-sm font-semibold text-muted">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{b.name}</span>
                        <span className={`block text-xs ${days !== null && days < 14 ? "text-danger" : "text-muted"}`}>
                          {pieces(b.sold, b)} sold ·{" "}
                          {days === 0 ? "none left" : days === null ? `${pieces(b.on_hand, b)} left` : `about ${days} ${days === 1 ? "day" : "days"} left`}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums">{dollars(Number(b.gross))}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className="card overflow-hidden">
          <header className="px-5 pb-2 pt-5 text-sm font-medium text-muted">Latest</header>
          {events.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-muted">Nothing yet.</p>
          ) : (
            <ol>
              {events.map((e) => (
                <li key={e.href}>
                  <Link href={e.href} className="flex items-center gap-3 border-t border-line px-5 py-3 hover:bg-ground/60">
                    <span className="w-14 shrink-0 text-xs text-muted">{shortDate(e.on)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{e.what}</span>
                      {e.detail && <span className="block truncate text-xs text-muted">{e.detail}</span>}
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{e.amount}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}

function Fact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-white/60">{label}</dt>
      <dd className="mt-0.5 truncate font-semibold tabular-nums">{value}</dd>
      {sub && <dd className="truncate text-xs text-white/60">{sub}</dd>}
    </div>
  );
}

const shortFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
function shortDate(d: Date): string {
  return shortFmt.format(new Date(d));
}

function greeting(): string {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(new Date()));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Tile({ href, label, dark, children }: { href: string; label: string; dark?: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`press group block rounded-2xl p-5 sm:p-6 ${dark ? "bg-ink text-white shadow-lg shadow-ink/10" : "card hover:border-ink/20"}`}
    >
      <div className={`mb-3 flex items-center justify-between text-sm font-medium ${dark ? "text-white/70" : "text-muted"}`}>
        {label}
        <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
      </div>
      {children}
    </Link>
  );
}
