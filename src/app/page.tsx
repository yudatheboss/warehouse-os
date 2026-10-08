import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { ledger, totals } from "@/lib/ledger";
import { dollars } from "@/lib/reports/money";
import { softwareOf, waitingByWarehouse } from "@/lib/sales";
import { CountUp, formatDate, todayIso } from "./ui";


/**
 * Home: sales across the top (the 30-day total, units, the change against the
 * 30 days before, the last statement, and a bar per week), then three tiles,
 * each a big number with a small picture under it: the balance with its line
 * over 60 days, stock with the products holding the most, and what needs a
 * person. Every block is a door to the page behind it.
 */
export default async function Home() {
  const me = await requireUser();
  const sql = await db();
  const { seller, supplier } = await parties(sql, me.company_id);

  const entries = seller && supplier ? await ledger(sql, seller, supplier) : [];
  const t = totals(entries);
  const lastPay = entries.filter((e) => e.kind === "payment").at(-1);

  // Sales by week (Monday to Sunday), this week and the four before it. By day,
  // a weekly statement lands on one date and flattens every other day.
  const weeks = await sql<{ start: string; gross: number }[]>`
    SELECT to_char(w.start, 'YYYY-MM-DD') AS start, coalesce(sum(l.gross_cents), 0)::bigint AS gross
    FROM generate_series(date_trunc('week', current_date) - interval '4 weeks', date_trunc('week', current_date), interval '1 week') AS w(start)
    LEFT JOIN (sale_lines l JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmed')
      ON l.status = 'sold' AND l.qty > 0 AND l.sold_on >= w.start::date AND l.sold_on < (w.start + interval '1 week')::date
    GROUP BY w.start ORDER BY w.start
  `;
  const weekMax = Math.max(1, ...weeks.map((w) => Number(w.gross)));
  const month = await sql<{ gross: number; n: number }[]>`
    SELECT coalesce(sum(l.gross_cents), 0)::bigint AS gross, coalesce(sum(l.qty), 0)::int AS n
    FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id
    WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0 AND l.sold_on > current_date - 30
  `;

  // The same count as Warehouses: every movement netted, so a sale booked to a
  // master takes off what its models received. Products are counted by master.
  const [stock] = await sql<{ ready: number; waiting: number; products: number }[]>`
    SELECT coalesce(sum(s.ready), 0)::int AS ready, coalesce(sum(s.waiting), 0)::int AS waiting,
           count(*) FILTER (WHERE s.total > 0)::int AS products
    FROM (
      SELECT coalesce(x.master_id, x.id) AS root,
             sum(m.qty) FILTER (WHERE m.state = 'processed') AS ready,
             sum(m.qty) FILTER (WHERE m.state = 'unprocessed') AS waiting,
             sum(m.qty) AS total
      FROM movements m JOIN products x ON x.id = m.product_id
      WHERE x.piece_name IS NULL
      GROUP BY 1
    ) s
  `;
  const inStock = stock.ready + stock.waiting;

  // The products holding the most, counted the same way (by master).
  const top = await sql<{ id: number; name: string; sku: string; total: number }[]>`
    SELECT r.id, r.name, r.sku, s.total
    FROM (
      SELECT coalesce(x.master_id, x.id) AS root, sum(m.qty)::int AS total
      FROM movements m JOIN products x ON x.id = m.product_id
      WHERE x.piece_name IS NULL
      GROUP BY 1
    ) s JOIN products r ON r.id = s.root
    WHERE s.total > 0
    ORDER BY s.total DESC, r.name
    LIMIT 5
  `;
  const topMax = Math.max(1, ...top.map((x) => x.total));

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
  // One line per warehouse with reports waiting, each going to where they wait.
  for (const w of await waitingByWarehouse(sql)) {
    const what = w.n === 1 ? "sales report" : "sales reports";
    todo.push([
      w.n,
      w.pushed ? `${what} sent by ${softwareOf(seller?.name)} to review in Warehouse ${w.number}` : `uploaded ${what} to review in Warehouse ${w.number}`,
      w.href,
    ]);
  }
  if (stock.waiting > 0) todo.push([stock.waiting, `${stock.waiting === 1 ? "unit is" : "units are"} waiting to be processed`, "/warehouses"]);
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

  const lastStatement = entries.filter((e) => e.kind === "report").at(-1);

  // The balance at the end of each of the last 60 days: up with sales, down at each payment.
  const BAL_DAYS = 60;
  const today = new Date(todayIso()).getTime();
  const DAY = 86_400_000;
  const balance = Array.from({ length: BAL_DAYS }, (_, i) => {
    const end = today - (BAL_DAYS - 1 - i) * DAY;
    return entries.filter((e) => new Date(e.on).getTime() <= end).reduce((s, e) => s + Number(e.amount), 0);
  });
  const balLo = Math.min(0, ...balance);
  const balHi = Math.max(1, ...balance);
  const y = (v: number) => (28 - ((v - balLo) / (balHi - balLo)) * 26).toFixed(2);
  const balLine = balance.map((v, i) => `${i ? "L" : "M"}${((i / (BAL_DAYS - 1)) * 100).toFixed(2)},${y(v)}`).join(" ");

  // Days since the last payment.
  const since = lastPay ? Math.round((new Date(todayIso()).getTime() - new Date(lastPay.on).getTime()) / DAY) : null;

  const first = me.name.split(" ")[0];

  return (
    <>
      <div className="mb-6">
        <p className="text-sm text-muted">{greeting()},</p>
        <h1 className="text-2xl font-bold tracking-tight capitalize sm:text-3xl">{first}</h1>
      </div>

      <Link href="/sales" className="press group mb-4 block rounded-2xl bg-ink p-5 text-white shadow-lg shadow-ink/10 sm:p-6">
        <div className="mb-3 flex items-center justify-between text-sm font-medium text-white/70">
          Sales, last 30 days
          <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
        </div>
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="text-4xl font-bold tracking-tight sm:text-5xl">
            <CountUp text={dollars(gross30)} />
          </div>
          <dl className="grid grid-cols-3 gap-4 text-sm md:gap-8">
            <Fact label="Sold" value={Number(month[0].n).toLocaleString()} sub="units" />
            <Fact
              label="Vs prior 30"
              value={change === null ? "None" : `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}%`}
              tone={change === null ? undefined : change >= 0 ? "up" : "down"}
            />
            <Fact
              label="Last statement"
              value={lastStatement ? dollars(Number(lastStatement.gross)) : "None"}
              sub={lastStatement ? formatDate(lastStatement.on) : ""}
            />
          </dl>
        </div>
        {/* One bar per week, its total above it and its Monday below. */}
        <div className="mt-6 flex h-36 items-end gap-2 sm:gap-4" aria-label="Sales by week">
          {weeks.map((w, i) => {
            const v = Number(w.gross);
            const now = i === weeks.length - 1;
            return (
              <div key={w.start} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                <span className="mb-1 text-xs font-semibold tabular-nums text-white/80">{v ? short(v) : ""}</span>
                <div
                  className={`animate-grow-up w-full rounded-t-md ${now ? "bg-white/40" : "bg-white/80"}`}
                  style={{ height: `${Math.max(2, (v / weekMax) * 100)}%` }}
                />
                <span className="mt-1.5 whitespace-nowrap text-[11px] text-white/60">{now ? "This week" : weekOf(w.start)}</span>
              </div>
            );
          })}
        </div>
      </Link>

      <div className="grid gap-4 md:grid-cols-3">
        <Tile href="/balance" label="Balance">
          <div className={`text-3xl font-bold tracking-tight ${t.due < 0 ? "text-danger" : ""}`}>
            <CountUp text={dollars(t.due)} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {!(seller && supplier)
              ? "Set up the companies on People"
              : lastPay && since !== null
                ? `Last payment ${dollars(Math.abs(Number(lastPay.amount)))}, ${since === 0 ? "today" : since === 1 ? "yesterday" : `${since} days ago`}`
                : "No payments yet"}
          </p>
          <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="mt-4 block h-16 w-full" aria-label="Balance, last 60 days">
            <path d={`${balLine} L100,30 L0,30 Z`} className="fill-accent/10" />
            <path d={balLine} className="fill-none stroke-accent" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </svg>
          <p className="mt-2 flex justify-between text-xs text-muted">
            <span>60 days ago</span>
            <span>Today</span>
          </p>
        </Tile>

        {/* Not one link: the heading goes to Warehouses, each product to its own page. */}
        <section className="card rounded-2xl p-5 sm:p-6">
          <Link href="/warehouses" className="group mb-3 flex items-center justify-between text-sm font-medium text-muted hover:text-ink">
            In stock
            <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
          </Link>
          <div className="text-3xl font-bold tracking-tight">
            <CountUp text={inStock.toLocaleString()} />
          </div>
          <p className="mt-1 text-sm text-muted">units of {stock.products} products</p>
          <ul className="mt-4 flex flex-col gap-2">
            {top.map((x) => (
              <li key={x.id}>
                <Link href={`/products/${x.id}`} className="group -mx-2 block rounded-lg px-2 py-1 hover:bg-ground">
                  <span className="flex justify-between gap-3 text-xs">
                    <span className="truncate font-medium">{x.name}</span>
                    <span className="shrink-0 tabular-nums text-muted">{x.total.toLocaleString()}</span>
                  </span>
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-ground">
                    <span className="animate-grow block h-full rounded-full bg-accent" style={{ width: `${(x.total / topMax) * 100}%` }} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {/* Not one link: every line goes to where that item is fixed. */}
        <section className="card rounded-2xl p-5 sm:p-6">
          <div className="mb-3 text-sm font-medium text-muted">Needs attention</div>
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
              <ul className="mt-2 flex flex-col text-sm">
                {todo.map(([n, text, href]) => (
                  <li key={text}>
                    <Link href={href} className="group -mx-2 flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-ground">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-danger" />
                      <span className="flex-1">
                        {n} {text}
                      </span>
                      <span aria-hidden className="text-muted transition-transform group-hover:translate-x-0.5">→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

    </>
  );
}

/** $14,528 as "$14.5k", for a label over a bar. */
function short(cents: number): string {
  const d = cents / 100;
  return d >= 1000 ? `$${(d / 1000).toFixed(d >= 10_000 ? 0 : 1)}k` : `$${Math.round(d)}`;
}

/** The Monday a week starts on, as "Sep 7". */
function weekOf(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Fact({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-white/60">{label}</dt>
      <dd className={`mt-0.5 truncate font-semibold tabular-nums ${tone === "up" ? "text-emerald-300" : tone === "down" ? "text-red-300" : ""}`}>{value}</dd>
      {sub && <dd className="truncate text-xs text-white/60">{sub}</dd>}
    </div>
  );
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
