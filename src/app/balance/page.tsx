import Link from "next/link";
import { AttachButton } from "../files/AttachButton";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { ledger, totals, type LedgerEntry } from "@/lib/ledger";
import { dollars } from "@/lib/reports/money";
import { CountUp, ErrorNote, formatDate, todayIso } from "../ui";
import { RecordSheet } from "./RecordSheet";

type Row = LedgerEntry & { balance: number };

const monthFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

/**
 * The balance between the two companies: one big number, three small ones,
 * one button to record anything, and the history a month at a time. The
 * newest month is open; the rest fold away with a one-line summary.
 */
export default async function BalancePage({ searchParams }: { searchParams: Promise<{ error?: string; added?: string }> }) {
  const me = await requireUser();
  const { error, added } = await searchParams;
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
  const rows = entries.reduce<Row[]>((acc, e) => [...acc, { ...e, balance: (acc.at(-1)?.balance ?? 0) + Number(e.amount) }], []);

  // Months, newest first, each with its entries newest first.
  const months = new Map<string, Row[]>();
  for (const r of [...rows].reverse()) {
    const k = new Date(r.on).toISOString().slice(0, 7);
    months.set(k, [...(months.get(k) ?? []), r]);
  }

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Balance</h1>
        <RecordSheet parties={[seller, supplier]} today={todayIso()} />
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

      <h2 className="mb-3 text-base font-semibold">History</h2>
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
                              {dollars(-Number(e.gross))} on the statement · {e.reason}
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
