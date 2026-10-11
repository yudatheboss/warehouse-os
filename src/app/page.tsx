import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { ledger, rhythm, totals } from "@/lib/ledger";
import { dollars } from "@/lib/reports/money";
import { softwareOf, waitingByWarehouse } from "@/lib/sales";
import { CountUp, formatDate, todayIso } from "./ui";
import { SalesChart, type ChartPoint } from "./SalesChart";
import { spanLabel, splitCents, spreadDays } from "@/lib/spread";

const DAYS = 30;

/**
 * Home: sales across the top (the 30-day total, units, the change against the
 * 30 days before, the last statement, and a line of sales per day), then three
 * tiles: the balance with the last payment and how much of everything owed is
 * paid, stock, and what needs a person. Every block is a door to the page behind it.
 */
export default async function Home() {
  const me = await requireUser();
  const sql = await db();
  const { seller, supplier } = await parties(sql, me.company_id);

  const entries = seller && supplier ? await ledger(sql, seller, supplier) : [];
  const t = totals(entries);
  const lastPay = entries.filter((e) => e.kind === "payment").at(-1);
  const pace = seller ? rhythm(entries, seller.name, todayIso()) : null;

  // Sales by day, the same 30 days as the total above them, newest last. A statement
  // covering several days is spread evenly over its working days (src/lib/spread.ts),
  // so statements reaching back up to a month before the window are read too.
  const [{ today: dbToday }] = await sql<{ today: string }[]>`SELECT current_date::text AS today`;
  const days = await sql<{ sold_on: string; report_date: string | null; period_end: string | null; gross: number }[]>`
    SELECT l.sold_on::text AS sold_on, r.report_date::text AS report_date, r.parsed->'statement'->>'period_end' AS period_end,
           sum(l.gross_cents)::bigint AS gross
    FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id
    WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0 AND l.sold_on > current_date - ${DAYS + 34}::int
    GROUP BY 1, 2, 3
  `;
  // Three extra days before the 30, so the first point of the average has its full week.
  const raw = Array.from({ length: DAYS + 3 }, () => 0);
  const spreadNote = new Map<number, string>();
  const dayIndex = (d: string) => DAYS + 2 - Math.round((Date.parse(`${dbToday}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86_400_000);
  for (const row of days) {
    const over = row.period_end && row.sold_on === row.report_date ? spreadDays(row.sold_on, row.period_end) : [row.sold_on];
    const parts = splitCents(Number(row.gross), over.length);
    over.forEach((d, k) => {
      const i = dayIndex(d);
      if (i < 0 || i >= raw.length) return;
      raw[i] += parts[k];
      if (over.length > 1) spreadNote.set(i, `part of the ${spanLabel(row.sold_on, row.period_end!)} statement, spread evenly`);
    });
  }
  // The line stops at the last day with sales: the newest days read zero only
  // because their statement has not arrived yet.
  const lastSale = raw.findLastIndex((v) => v > 0);
  // Each point is the average of the week around it (three days either side,
  // fewer at the newest end), so a weekly statement booked on one day and the
  // empty weekends do not read as spikes and drops.
  const bars = raw.slice(3, Math.max(4, lastSale + 1)).map((_, j) => {
    const i = j + 3;
    const week = raw.slice(i - 3, Math.min(i + 4, lastSale + 1));
    return week.reduce((s, v) => s + v, 0) / Math.max(1, week.length);
  });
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

  // Each of the last 30 days: units delivered in, units sold out, and on hand at the end of it,
  // counted the same way as above.
  const stockDays = await sql<{ day: string; inn: number; out: number; units: number }[]>`
    SELECT g.day::date::text AS day,
           coalesce(sum(m.qty) FILTER (WHERE m.qty > 0 AND m.at::date = g.day::date), 0)::int AS inn,
           coalesce(-sum(m.qty) FILTER (WHERE m.qty < 0 AND m.at::date = g.day::date), 0)::int AS out,
           coalesce(sum(m.qty) FILTER (WHERE m.at < g.day::date + 1), 0)::int AS units
    FROM generate_series(current_date - 29, current_date, interval '1 day') AS g(day)
    LEFT JOIN (movements m JOIN products x ON x.id = m.product_id AND x.piece_name IS NULL) ON m.at < g.day::date + 1
    GROUP BY g.day ORDER BY g.day
  `;
  // One scale for both directions, so a tall green bar and a short red one compare honestly.
  const flowMax = Math.max(1, ...stockDays.flatMap((s) => [s.inn, s.out]));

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

  // How current these numbers are: the last day any counted statement covers
  // (a weekly statement's last day, not its first).
  const [cover] = await sql<{ through: string | null; days: number | null }[]>`
    SELECT max(coalesce((r.parsed->'statement'->>'period_end')::date, r.report_date))::text AS through,
           (current_date - max(coalesce((r.parsed->'statement'->>'period_end')::date, r.report_date)))::int AS days
    FROM sales_reports r WHERE r.status = 'confirmed'
  `;
  // Fresh when the newest statement is from the last three days (a weekend between is normal).
  const fresh = cover.days !== null && cover.days <= 3;

  // How caught up the seller is: of everything owed so far, the part paid.
  const owedSoFar = t.paid + Math.max(0, t.due);
  const paidPct = owedSoFar > 0 ? Math.min(100, (t.paid / owedSoFar) * 100) : 100;

  // Days since the last payment.
  const DAY = 86_400_000;
  const since = lastPay ? Math.round((new Date(todayIso()).getTime() - new Date(lastPay.on).getTime()) / DAY) : null;

  const max = Math.max(1, ...bars);
  const pts = bars.map((v, i) => [(i / Math.max(1, bars.length - 1)) * 100, 28 - (v / max) * 24] as const);
  // One soft curve through the points (Catmull-Rom as cubic Béziers).
  const f = (n: number) => n.toFixed(2);
  const salesLine = pts
    .map(([x, y], i) => {
      if (i === 0) return `M${f(x)},${f(y)}`;
      const [x0, y0] = pts[Math.max(0, i - 2)];
      const [x1, y1] = pts[i - 1];
      const [x3, y3] = pts[Math.min(pts.length - 1, i + 1)];
      return `C${f(x1 + (x - x0) / 6)},${f(y1 + (y - y0) / 6)} ${f(x - (x3 - x1) / 6)},${f(y - (y3 - y1) / 6)} ${f(x)},${f(y)}`;
    })
    .join(" ");
  // What the crosshair shows at each point: point j is DAYS - 1 - j days ago,
  // counted from the database's today, the same today the days were counted from.
  const todayNoon = new Date(`${dbToday}T12:00:00`).getTime();
  const chartPoints: ChartPoint[] = pts.map(([x, y], j) => ({
    x,
    y,
    date: formatDate(new Date(todayNoon - (DAYS - 1 - j) * 86_400_000)),
    day: dollars(raw[j + 3]),
    note: spreadNote.get(j + 3),
    avg: dollars(Math.round(bars[j])),
  }));
  const first = me.name.split(" ")[0];

  return (
    <>
      <div className="mb-6">
        <p className="text-sm text-muted">{greeting()},</p>
        <h1 className="text-2xl font-bold tracking-tight capitalize sm:text-3xl">{first}</h1>
      </div>

      <Link href="/sales" className="press group mb-4 block overflow-hidden rounded-2xl bg-ink p-5 text-white shadow-lg shadow-ink/10 sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-3 text-sm font-medium text-white/70">
          Sales, last 30 days
          <span className="flex items-center gap-3">
            {cover.through && (
              <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white/80">
                <span className={`h-1.5 w-1.5 rounded-full ${fresh ? "bg-emerald-400" : "bg-amber-400"}`} />
                Updated{" "}
                {new Date(`${cover.through}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </span>
            )}
            <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
          </span>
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
        <SalesChart line={salesLine} points={chartPoints} />
      </Link>

      {/* The three tiles are one height. Needs attention is kept to two items so it fits
          that height; the rest open in a panel over the page, so opening it never stretches the row. */}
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
          {pace?.late ? (
            <p className="mt-1 text-sm font-semibold text-amber-600">
              {pace.late} {pace.late === 1 ? "day" : "days"} late. Usually every {pace.every} days.
            </p>
          ) : null}
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-ground" aria-label={`${Math.floor(paidPct)}% of everything owed is paid`}>
            <span className="animate-grow block h-full rounded-full bg-accent" style={{ width: `${paidPct}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted">
            {Math.floor(paidPct)}% of everything owed is paid
          </p>
        </Tile>

        <Tile href="/warehouses" label="In stock">
          <div className="text-3xl font-bold tracking-tight">
            <CountUp text={inStock.toLocaleString()} />
          </div>
          <p className="mt-1 text-sm text-muted">units of {stock.products} products</p>
          {/* Each day, last 30: green up for units delivered, red down for units sold, from a middle line.
              Hovering (or tapping) a day shows both and what was on hand at the end of it. */}
          <div className="relative mt-4 flex h-20 gap-[2px]">
            <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-line" />
            {stockDays.map((s, i) => {
              const up = s.inn ? Math.max(4, (s.inn / flowMax) * 100) : 0;
              const down = s.out ? Math.max(4, (s.out / flowMax) * 100) : 0;
              const align = i < stockDays.length / 4 ? "left-0" : i > (stockDays.length * 3) / 4 ? "right-0" : "left-1/2 -translate-x-1/2";
              return (
                <span key={s.day} tabIndex={0} className="group/bar relative flex h-full flex-1 flex-col rounded-sm outline-none hover:bg-ground focus:bg-ground">
                  <span className="flex flex-1 items-end">
                    <span className="animate-grow-up block w-full rounded-t-sm bg-emerald-500" style={{ height: `${up}%`, animationDelay: `${i * 12}ms` }} />
                  </span>
                  <span className="flex flex-1 items-start">
                    <span className="block w-full rounded-b-sm bg-red-400" style={{ height: `${down}%` }} />
                  </span>
                  <span
                    className={`pointer-events-none absolute bottom-full z-10 mb-1.5 hidden whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-lg group-hover/bar:block group-focus/bar:block ${align}`}
                  >
                    <span className="block font-semibold">{formatDate(`${s.day}T12:00:00`)}</span>
                    {s.inn > 0 && <span className="block tabular-nums text-emerald-300">+{s.inn.toLocaleString()} delivered</span>}
                    {s.out > 0 && <span className="block tabular-nums text-red-300">−{s.out.toLocaleString()} sold</span>}
                    <span className="block tabular-nums text-white/70">{s.units.toLocaleString()} on hand</span>
                  </span>
                </span>
              );
            })}
          </div>
        </Tile>

        {/* Not one link: every line goes to where that item is fixed. */}
        <section className="card relative rounded-2xl p-5 sm:p-6">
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
              <ul className="mt-2 flex flex-col text-sm">{todo.slice(0, 2).map(todoLine)}</ul>
              {todo.length > 2 && (
                <details className="group/more text-sm">
                  <summary className="-mx-2 cursor-pointer list-none rounded-lg px-2 py-1.5 font-semibold text-accent hover:bg-ground">
                    <span className="group-open/more:hidden">Show {todo.length - 2} more</span>
                    <span className="hidden group-open/more:inline">Show less</span>
                  </summary>
                  <ul className="card absolute inset-x-0 top-full z-20 mt-2 flex flex-col rounded-2xl p-3 text-sm shadow-lg">{todo.slice(2).map(todoLine)}</ul>
                </details>
              )}
            </>
          )}
        </section>
      </div>

    </>
  );
}

function todoLine([n, text, href]: [number, string, string]) {
  return (
    <li key={text}>
      <Link href={href} className="group -mx-2 flex items-start gap-2 rounded-lg px-2 py-1 hover:bg-ground">
        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-danger" />
        <span className="min-w-0 flex-1 leading-snug">
          {n} {text}
        </span>
        <span aria-hidden className="text-muted transition-transform group-hover:translate-x-0.5">→</span>
      </Link>
    </li>
  );
}

function Fact({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-white/60">{label}</dt>
      <dd className={`mt-0.5 truncate font-semibold tabular-nums ${tone === "up" ? "text-emerald-300" : tone === "down" ? "text-red-300" : ""}`}>
        <CountUp text={value} />
      </dd>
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
