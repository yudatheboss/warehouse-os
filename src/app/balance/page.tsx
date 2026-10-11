import Link from "next/link";
import { AttachButton } from "../files/AttachButton";
import { canEdit, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { ledger, needsProof, rhythm, tone, totals, type LedgerEntry } from "@/lib/ledger";
import { dollars } from "@/lib/reports/money";
import { CountUp, ErrorNote, formatDate, todayIso } from "../ui";
import { Flash } from "../Flash";
import { RecordSheet } from "./RecordSheet";
import { DatePicker } from "@/components/ui/date-picker";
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
  const pace = rhythm(entries, seller.name, todayIso());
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
          {canEdit(me) && (
            <div className="flex-1">
              <RecordSheet parties={[seller, supplier]} today={todayIso()} />
            </div>
          )}
        </div>
      </div>
      <ErrorNote message={error} />
      <Flash message={added && "Saved."} param="added" />

      {/* An overdue payment rings the card in amber, like a late bill. */}
      <section className={`mb-4 rounded-2xl bg-ink p-6 text-white shadow-lg shadow-ink/10 ${pace?.late ? "ring-4 ring-amber-400" : ""}`}>
        <div className="text-sm text-white/70">Balance due</div>
        <div className={`mt-1 text-4xl font-bold tracking-tight sm:text-5xl ${t.due < 0 ? "text-red-300" : ""}`}>
          <CountUp text={dollars(t.due)} />
        </div>
        <div className="mt-1 text-sm text-white/70">
          {seller.name} owes {supplier.name}
        </div>
        {pace && (
          <div className={`mt-3 text-sm ${pace.late ? "font-semibold text-amber-300" : "text-white/60"}`}>
            {pace.late
              ? `Payment is ${pace.late} ${pace.late === 1 ? "day" : "days"} late. ${seller.name} usually pays every ${pace.every} days.`
              : `${seller.name} usually pays every ${pace.every} days. Last payment ${pace.since === 0 ? "today" : pace.since === 1 ? "yesterday" : `${pace.since} days ago`}.`}
          </div>
        )}
      </section>

      {/* Each tile is one kind of entry; tapping it shows only those in the history, tapping again clears. */}
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ["sales", "Our share of sales", t.share, "+"],
            ["refunds", "Refunds", t.refunds, "−"],
            ["payments", "Payments", t.paid, "−"],
            ["other", "Rent and other", t.other, "−"],
          ] as const
        ).map(([key, label, value, base]) => {
          // A negative part flips its sign, so the tile never reads "− -$X".
          const sign = value < 0 ? (base === "+" ? "−" : "+") : base;
          const on = show === key;
          const params = new URLSearchParams({ ...(on ? {} : { show: key }), ...(q.side ? { side: q.side } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) });
          return (
            <Link
              key={key}
              href={`/balance${params.size ? `?${params}` : ""}`}
              aria-pressed={on}
              className={`press flex flex-col justify-between rounded-2xl border-2 p-4 transition-colors ${
                on ? "border-ink bg-ink text-white" : "card border-transparent hover:border-ink/20"
              }`}
            >
              <span className={`text-sm font-medium ${on ? "text-white/80" : "text-muted"}`}>{label}</span>
              <span className="mt-1 whitespace-nowrap text-lg font-bold tabular-nums sm:text-2xl">
                <span className={`mr-0.5 ${on ? "text-white/60" : sign === "+" ? "text-ink/40" : "text-accent"}`}>{sign}</span>
                <CountUp text={dollars(Math.abs(value))} />
              </span>
            </Link>
          );
        })}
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
                    <li
                      key={`${e.kind}${e.id}`}
                      className={`flex items-start gap-3 border-b border-l-4 border-b-line px-4 py-3 last:border-b-0 ${
                        tone(e, seller.name) === "in" ? "border-l-emerald-500" : "border-l-red-400"
                      }`}
                    >
                      <div className="min-w-0 flex-1 text-sm">
                        {e.kind === "report" ? (
                          <>
                            <Link href={`/sales/${e.id}`} className="font-medium hover:underline">
                              Sales
                            </Link>
                            <div className="text-xs text-muted">
                              {formatDate(e.on)}
                              {e.period_to && formatDate(e.period_to) !== formatDate(e.on) && ` to ${formatDate(e.period_to)}`}
                              {" · "}gross {dollars(Number(e.gross))} · added {formatDate(e.added_at)}
                            </div>
                          </>
                        ) : e.kind === "refund" ? (
                          <>
                            <Link href={`/balance/refunds/${e.id}`} className="font-medium hover:underline">
                              Refund
                            </Link>
                            <div className="truncate text-xs text-muted">
                              {formatDate(e.on)} · {e.share_pct ?? 50}% of {dollars(-Number(e.gross))} · {short(e.reason)} · added {formatDate(e.added_at)}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <Link href={`/balance/payments/${e.id}`} className="font-medium hover:underline">
                                {e.kind === "payment" ? "Payment" : headline(e.reason)}
                              </Link>
                              {needsProof(e) ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Needs proof</span>
                              ) : (
                                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">✓ Proof</span>
                              )}
                            </div>
                            <div className="text-xs text-muted">
                              {[
                                formatDate(e.on),
                                `${e.from_name} → ${e.to_name}`,
                                e.kind === "payment" ? e.reason : detail(e.reason),
                                e.share_pct !== null && e.share_pct !== 100 ? `${e.share_pct}% of ${dollars(Number(e.full))}` : "",
                                e.period_from ? `for ${formatDate(e.period_from)} to ${formatDate(e.period_to ?? e.period_from)}` : "",
                                `added ${formatDate(e.added_at)}`,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                              {e.receipt_id ? (
                                <>
                                  {" · "}
                                  <a href={`/api/files/${e.receipt_id}`} target="_blank" className="font-semibold text-accent hover:underline">
                                    Receipt
                                  </a>
                                </>
                              ) : canEdit(me) ? (
                                <>
                                  {" · "}
                                  <AttachButton owner="wire_receipt" id={e.id} label="Attach receipt" />
                                </>
                              ) : (
                                " · No receipt"
                              )}
                            </div>
                          </>
                        )}
                      </div>
                      <div className={`shrink-0 text-sm font-semibold tabular-nums ${tone(e, seller.name) === "in" ? "text-emerald-700" : "text-red-600"}`}>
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

/** "Refund: Nespresso Vertuo Next (Machine Only), item damaged" → "Nespresso Vertuo Next". */
function short(reason: string): string {
  return reason.replace(/^Refund:\s*/, "").split(/[,(]/)[0].trim();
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
            <DatePicker name="from" defaultValue={from} placeholder="Any day" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-muted">To</span>
            <DatePicker name="to" defaultValue={to} placeholder="Today" />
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
