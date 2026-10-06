import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { ledger, totals } from "@/lib/ledger";
import { dollars } from "@/lib/reports/money";
import { CountUp, formatDate } from "./ui";

const DAYS = 30;

/**
 * Home: the money across the top (the balance and its line over time, paid
 * this month, last payment, last statement), and three tiles under it (sales, stock, what needs a
 * person). Every block is a door to the page behind it.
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

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  const paidThisMonth = entries
    .filter((e) => e.kind === "payment" && new Date(e.on).toISOString().slice(0, 7) === monthStart.toISOString().slice(0, 7))
    .reduce((t, e) => t - Number(e.amount), 0);
  const lastStatement = entries.filter((e) => e.kind === "report").at(-1);

  // The balance after each day's entries, oldest first, as one line across the band.
  const daily: number[] = [];
  let running = 0;
  entries.forEach((e, i) => {
    running += Number(e.amount);
    const next = entries[i + 1];
    if (!next || new Date(next.on).getTime() !== new Date(e.on).getTime()) daily.push(running);
  });
  const lo = Math.min(0, ...daily);
  const hi = Math.max(1, ...daily);
  const trend =
    daily.length > 1
      ? daily.map((v, i) => `${i ? "L" : "M"}${((i / (daily.length - 1)) * 100).toFixed(2)},${(28 - ((v - lo) / (hi - lo)) * 26).toFixed(2)}`).join(" ")
      : "";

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
          Balance
          <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
        </div>
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <div className={`text-4xl font-bold tracking-tight sm:text-5xl ${t.due < 0 ? "text-red-300" : ""}`}>
              <CountUp text={dollars(t.due)} />
            </div>
            {!(seller && supplier) && <p className="mt-1 text-sm text-white/70">Set up the companies on People</p>}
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
        {trend && (
          <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="mt-5 block h-12 w-full" aria-label="Balance over time">
            <path d={`${trend} L100,30 L0,30 Z`} className="fill-white/10" />
            <path d={trend} className="fill-none stroke-white/70" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </Link>

      <div className="grid gap-4 md:grid-cols-3">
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
