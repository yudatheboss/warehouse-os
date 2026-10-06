import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { ledger, totals } from "@/lib/ledger";
import { dollars } from "@/lib/reports/money";
import { CountUp, formatDate } from "./ui";

const WEEKS = 12;

/**
 * Home: four tiles, each one number and one line, each a door to the page
 * behind it. Balance, sales, stock, and whatever needs a person.
 */
export default async function Home() {
  const me = await requireUser();
  const sql = await db();
  const { seller, supplier } = await parties(sql, me.company_id);

  const entries = seller && supplier ? await ledger(sql, seller, supplier) : [];
  const t = totals(entries);
  const lastPay = entries.filter((e) => e.kind === "payment").at(-1);

  // Sales by week, the last 12 weeks, newest last. Weeks end today.
  const weeks = await sql<{ w: number; gross: number }[]>`
    SELECT ((current_date - l.sold_on) / 7)::int AS w, sum(l.gross_cents)::bigint AS gross
    FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id
    WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0 AND l.sold_on > current_date - ${WEEKS * 7}::int
    GROUP BY 1
  `;
  const bars = Array.from({ length: WEEKS }, (_, i) => Number(weeks.find((x) => x.w === WEEKS - 1 - i)?.gross ?? 0));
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

  const max = Math.max(1, ...bars);
  const first = me.name.split(" ")[0];

  return (
    <>
      <div className="mb-6">
        <p className="text-sm text-muted">{greeting()},</p>
        <h1 className="text-2xl font-bold tracking-tight capitalize sm:text-3xl">{first}</h1>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Tile href="/balance" label="Balance due" dark>
          <div className={`text-4xl font-bold tracking-tight ${t.due < 0 ? "text-red-300" : ""}`}>
            <CountUp text={dollars(t.due)} />
          </div>
          <p className="mt-1 text-sm text-white/70">
            {seller && supplier ? `${seller.name} owes ${supplier.name}` : "Set up the companies on People"}
          </p>
          {lastPay && (
            <p className="mt-4 text-xs text-white/60">
              Last payment {dollars(Math.abs(Number(lastPay.amount)))}, {lastPay.from_name} to {lastPay.to_name}, {formatDate(lastPay.on)}
            </p>
          )}
        </Tile>

        <Tile href="/sales" label="Sales, last 30 days">
          <div className="text-4xl font-bold tracking-tight">
            <CountUp text={dollars(Number(month[0].gross))} />
          </div>
          <p className="mt-1 text-sm text-muted">{Number(month[0].n).toLocaleString()} sold</p>
          <div className="mt-4 flex h-12 items-end gap-1" aria-label="Sales per week, last 12 weeks">
            {bars.map((b, i) => (
              <span
                key={i}
                className={`animate-grow-up flex-1 rounded-sm ${i === bars.length - 1 ? "bg-accent" : "bg-accent/30"}`}
                style={{ height: `${Math.max(4, (b / max) * 100)}%`, animationDelay: `${i * 30}ms` }}
              />
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">Each bar is a week</p>
        </Tile>

        <Tile href="/warehouses" label="In stock">
          <div className="text-4xl font-bold tracking-tight">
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
              <div className="text-4xl font-bold tracking-tight text-accent">All clear</div>
              <p className="mt-1 text-sm text-muted">Nothing is waiting on anyone.</p>
            </>
          ) : (
            <>
              <div className="text-4xl font-bold tracking-tight">
                <CountUp text={String(todo[0][0])} />
              </div>
              <p className="mt-1 text-sm text-muted">{todo[0][1]}</p>
              {todo.length > 1 && (
                <ul className="mt-4 flex flex-col gap-1.5 text-sm">
                  {todo.slice(1).map(([n, text]) => (
                    <li key={text} className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-danger" />
                      {n} {text}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Tile>
      </div>
    </>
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
