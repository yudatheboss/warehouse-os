import Link from "next/link";
import { AttachButton } from "../files/AttachButton";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { ledger, totals, type LedgerEntry } from "@/lib/ledger";
import { dollars } from "@/lib/reports/money";
import { CountUp, ErrorNote, formatDate, todayIso } from "../ui";
import { RecordSheet } from "./RecordSheet";
import { Choices, FilterSheet } from "../FilterSheet";

type Row = LedgerEntry & { balance: number };

const monthFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

/**
 * The balance between the two companies: one big number, three small ones,
 * one button to record anything, and the history a month at a time. The
 * newest month is open; the rest fold away with a one-line summary.
 */
type Show = "" | "sales" | "refunds" | "payments" | "other";
const SHOW: [Show, string][] = [["", "All"], ["sales", "Sales"], ["refunds", "Refunds"], ["payments", "Payments"], ["other", "Rent and other"]];
const KIND: Record<Exclude<Show, "">, LedgerEntry["kind"]> = { sales: "report", refunds: "refund", payments: "payment", other: "expense" };

export default async function BalancePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; added?: string; show?: string; side?: string; from?: string; to?: string }>;
}) {
  const me = await requireUser();
  const q = await searchParams;
  const { error, added } = q;
  const show: Show = SHOW.some(([v]) => v === q.show) ? (q.show as Show) : "";
  const isDate = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "");
  const from = isDate(q.from);
  const to = isDate(q.to);
  const sql = await db();
  const { seller, supplier } = await parties(sql, me.company_id);

  if (!seller || !supplier) {
    return (
      <>
        <h1 className="mb-6 text-2xl font-bold tracking-tight sm:text-3xl">Balance</h1>
        <p className="card px-5 py-6 text-sm">
          Set which company supplies and which sells on{" "}
          <Link href="/people#companies" className="font-semibold text-accent hover:underline">
            People
          </Link>
          . The balance runs between the two.
        </p>
      </>
    );
  }

  const entries = await ledger(sql, seller, supplier);
  const t = totals(entries);
  const all = entries.reduce<Row[]>((acc, e) => [...acc, { ...e, balance: (acc.at(-1)?.balance ?? 0) + Number(e.amount) }], []);
  // The filter narrows the history only. The balance above it is always the whole of it.
  const side = q.side === "seller" ? seller : q.side === "supplier" ? supplier : null;
  const day = (d: Date) => new Date(d).toISOString().slice(0, 10);
  const rows = all.filter(
    (e) =>
      (!show || e.kind === KIND[show]) &&
      (!side || e.from_name === side.name) &&
      (!from || day(e.on) >= from) &&
      (!to || day(e.on) <= to),
  );
  const active = [SHOW.find(([v]) => v === show && v)?.[1], side ? `Paid by ${side.name}` : "", from || to ? `${from || "start"} to ${to || "today"}` : ""].filter(
    Boolean,
  ) as string[];
  const shownSum = rows.reduce((t, e) => t + Number(e.amount), 0);

  // Months, newest first, each with its entries newest first.
  const months = new Map<string, Row[]>();
  for (const r of [...rows].reverse()) {
    const k = new Date(r.on).toISOString().slice(0, 7);
    months.set(k, [...(months.get(k) ?? []), r]);
  }

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-2">
          <h1 className="mr-auto text-2xl font-bold tracking-tight sm:text-3xl">Balance</h1>
          <span className="sm:hidden">
            <BalanceFilter show={show} side={q.side ?? ""} from={from} to={to} active={active.length} seller={seller.name} supplier={supplier.name} />
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:block">
            <BalanceFilter show={show} side={q.side ?? ""} from={from} to={to} active={active.length} seller={seller.name} supplier={supplier.name} />
          </span>
          <div className="flex-1">
            <RecordSheet parties={[seller, supplier]} today={todayIso()} />
          </div>
        </div>
      </div>
      <ErrorNote message={error} />
      {added && <p className="mb-4 rounded-xl bg-accent-soft px-4 py-2.5 text-sm text-accent">Saved.</p>}

      <section className="mb-4 rounded-2xl bg-ink p-6 text-white shadow-lg shadow-ink/10">
        <div className="text-sm text-white/70">Balance due</div>
        <div className={`mt-1 text-4xl font-bold tracking-tight sm:text-5xl ${t.due < 0 ? "text-red-300" : ""}`}>
          <CountUp text={dollars(t.due)} />
        </div>
        <div className="mt-1 text-sm text-white/70">
          {seller.name} owes {supplier.name}
        </div>
      </section>

      <div className="card mb-8 grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Stat label="Share of sales" value={dollars(t.share)} />
        <Stat label="Payments" value={dollars(t.paid)} />
        <Stat label="Refunds, rent, other" value={dollars(t.refunds + t.other)} />
      </div>

      <h2 className="mb-1 text-base font-semibold">History</h2>
      {active.length > 0 ? (
        <p className="mb-3 text-sm text-muted">
          {active.join(" · ")} · {rows.length} {rows.length === 1 ? "entry" : "entries"}, {signed(shownSum)} ·{" "}
          <Link href="/balance" className="font-semibold text-accent hover:underline">
            Clear
          </Link>
        </p>
      ) : (
        <div className="mb-3" />
      )}
      {months.size === 0 ? (
        <p className="card px-4 py-10 text-center text-sm text-muted">Nothing yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {[...months.entries()].map(([key, items], i) => {
            const sum = (k: LedgerEntry["kind"]) => items.filter((e) => e.kind === k).reduce((s, e) => s + Number(e.amount), 0);
            return (
              <details key={key} open={i === 0} className="card group overflow-hidden">
                <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 hover:bg-ground/60">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{monthFmt.format(new Date(key + "-01"))}</div>
                    <div className="text-xs text-muted">
                      {[
                        sum("report") ? `Sales +${dollars(sum("report"))}` : "",
                        sum("payment") ? `Payments ${signed(sum("payment"))}` : "",
                        sum("refund") ? `Refunds ${signed(sum("refund"))}` : "",
                        sum("expense") ? `Other ${signed(sum("expense"))}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-semibold tabular-nums">{dollars(items[0].balance)}</div>
                    <div className="text-[11px] text-muted">at month end</div>
                  </div>
                  <span aria-hidden className="text-muted transition-transform group-open:rotate-90">›</span>
                </summary>
                <ol className="border-t border-line">
                  {items.map((e) => (
                    <li key={`${e.kind}${e.id}`} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0">
                      <span
                        aria-hidden
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${e.kind === "report" ? "bg-accent" : e.kind === "payment" ? "bg-ink" : "bg-amber-400"}`}
                      />
                      <div className="min-w-0 flex-1 text-sm">
                        {e.kind === "report" ? (
                          <>
                            <Link href={`/sales/${e.id}`} className="font-medium hover:underline">
                              Sales
                            </Link>
                            <div className="text-xs text-muted">
                              {formatDate(e.on)}
                              {e.period_to && formatDate(e.period_to) !== formatDate(e.on) && ` to ${formatDate(e.period_to)}`}
                              {" · "}gross {dollars(Number(e.gross))}
                            </div>
                          </>
                        ) : e.kind === "refund" ? (
                          <>
                            <Link href={`/sales/${e.id}`} className="font-medium hover:underline">
                              Refund
                            </Link>
                            <div className="text-xs text-muted">
                              {formatDate(e.on)}
                              {e.period_to && formatDate(e.period_to) !== formatDate(e.on) && ` to ${formatDate(e.period_to)}`}
                              {" · "}
                              {e.share_pct ?? 50}% of {dollars(-Number(e.gross))} refunded · {e.reason}
                              {e.file_id && (
                                <>
                                  {" · "}
                                  <a href={`/api/files/${e.file_id}`} className="font-semibold text-accent hover:underline">
                                    Statement PDF
                                  </a>
                                </>
                              )}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-medium">{e.kind === "payment" ? "Payment" : headline(e.reason)}</div>
                            <div className="text-xs text-muted">
                              {[
                                formatDate(e.on),
                                `${e.from_name} → ${e.to_name}`,
                                e.kind === "payment" ? e.reason : detail(e.reason),
                                e.share_pct !== null && e.share_pct !== 100 ? `${e.share_pct}% of ${dollars(Number(e.full))}` : "",
                                e.period_from ? `for ${formatDate(e.period_from)} to ${formatDate(e.period_to ?? e.period_from)}` : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                              {" · "}
                              {e.file_id ? (
                                <a href={`/api/files/${e.file_id}`} className="font-semibold text-accent hover:underline">
                                  Proof
                                </a>
                              ) : (
                                <AttachButton owner="wire" id={e.id} label="Attach proof" />
                              )}
                            </div>
                          </>
                        )}
                      </div>
                      <div className={`shrink-0 text-sm font-semibold tabular-nums ${Number(e.amount) < 0 ? "text-accent" : ""}`}>
                        {signed(Number(e.amount))}
                      </div>
                    </li>
                  ))}
                </ol>
              </details>
            );
          })}
        </div>
      )}
    </>
  );
}

/** An expense's reason is "Rent: Boggy Creek" (new) or free text (older entries). */
function headline(reason: string): string {
  const first = reason.split(" · ")[0];
  return first.includes(": ") ? first.split(": ")[0] : first || "Other";
}
function detail(reason: string): string {
  const [first, ...rest] = reason.split(" · ");
  return [first.includes(": ") ? first.split(": ").slice(1).join(": ") : "", ...rest].filter(Boolean).join(" · ");
}

function signed(n: number): string {
  return (n < 0 ? "−" : "+") + dollars(Math.abs(n));
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 py-3 sm:block">
      <div className="text-sm text-muted">{label}</div>
      <div className="font-semibold tabular-nums sm:mt-0.5 sm:text-lg">
        <CountUp text={value} />
      </div>
    </div>
  );
}

function BalanceFilter({
  show,
  side,
  from,
  to,
  active,
  seller,
  supplier,
}: {
  show: string;
  side: string;
  from: string;
  to: string;
  active: number;
  seller: string;
  supplier: string;
}) {
  const INPUT = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-white px-3 text-base";
  return (
    <FilterSheet count={active} title="Filter the history">
      <form action="/balance" className="flex flex-col gap-5">
        <div className="flex flex-col gap-2 text-sm">
          <span className="font-medium text-muted">Show</span>
          <Choices name="show" value={show} options={SHOW} />
        </div>
        <div className="flex flex-col gap-2 text-sm">
          <span className="font-medium text-muted">Paid by</span>
          <Choices name="side" value={side} options={[["", "Either"], ["seller", seller], ["supplier", supplier]]} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-muted">From</span>
            <input name="from" type="date" defaultValue={from} className={INPUT} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-muted">To</span>
            <input name="to" type="date" defaultValue={to} className={INPUT} />
          </label>
        </div>
        <div className="flex gap-2">
          <button className="press min-h-12 flex-1 rounded-full bg-ink px-5 text-base font-semibold text-white hover:bg-ink/85">Show results</button>
          {active > 0 && (
            <Link href="/balance" className="flex min-h-12 items-center rounded-full px-4 text-sm font-semibold text-muted hover:text-ink">
              Clear
            </Link>
          )}
        </div>
      </form>
    </FilterSheet>
  );
}
