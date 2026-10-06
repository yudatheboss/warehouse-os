import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { dollars } from "@/lib/reports/money";
import { PageTitle, ErrorNote, Field, Button, formatDate, todayIso } from "../ui";
import { FileUpload } from "../files/FileUpload";
import { addEntry } from "./actions";

type Entry = {
  kind: "report" | "payment" | "expense";
  id: number;
  on: Date;
  gross: number; // reports only
  amount: number; // + raises what the seller owes, − lowers it
  label: string; // report label, or a ledger entry's confirmation number
  reason: string;
  period_from: Date | null;
  period_to: Date | null;
  file_id: number | null;
  who: string | null;
};

/**
 * One balance between the two parties, as a ledger. Each counted report adds
 * the supplier's share of what sold (the seller keeps theirs from the
 * payouts). Every other line is an entry: a payment (money moved) or an
 * expense (rent one side covered, a return, a refund, any charge), each
 * lowering or raising the balance. Worked out every time; nothing stores a
 * balance.
 */
export default async function BalancePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; added?: string }>;
}) {
  const me = await requireUser();
  const { error, added } = await searchParams;
  const sql = await db();
  const { seller, supplier } = await parties(sql, me.company_id);

  if (!seller || !supplier) {
    return (
      <>
        <PageTitle>Balance</PageTitle>
        <p className="rounded-lg border border-line bg-white px-4 py-6 text-sm">
          Set which company supplies and which sells on{" "}
          <Link href="/people#companies" className="font-semibold text-accent hover:underline">
            People
          </Link>
          . The balance runs between the two.
        </p>
      </>
    );
  }

  const entries = await sql<Entry[]>`
    SELECT 'report' AS kind, r.id, coalesce(r.report_date, r.confirmed_at::date) AS on,
           coalesce(sum(l.gross_cents), 0)::bigint AS gross,
           coalesce(sum(l.supplier_share_cents), 0)::bigint AS amount,
           r.report_label AS label, '' AS reason, NULL::date AS period_from,
           (r.parsed->'statement'->>'period_end')::date AS period_to,
           NULL::int AS file_id, NULL AS who
    FROM sales_reports r LEFT JOIN sale_lines l ON l.report_id = r.id AND l.status = 'sold'
    WHERE r.status = 'confirmed' AND r.seller_company_id = ${seller.id} AND r.supplier_company_id = ${supplier.id}
    GROUP BY r.id
    UNION ALL
    SELECT w.kind, w.id, w.sent_on, 0,
           CASE WHEN w.from_company_id = ${seller.id} THEN -w.amount_cents ELSE w.amount_cents END,
           w.confirmation, concat_ws(' · ', nullif(w.reason, ''), nullif(w.note, '')), w.period_from, w.period_to,
           (SELECT f.id FROM files f WHERE f.owner_type = 'wire' AND f.owner_id = w.id AND f.archived_at IS NULL
            ORDER BY f.id LIMIT 1),
           u.name
    FROM wires w LEFT JOIN users u ON u.id = w.created_by
    WHERE w.voided_at IS NULL
      AND ((w.from_company_id = ${seller.id} AND w.to_company_id = ${supplier.id})
        OR (w.from_company_id = ${supplier.id} AND w.to_company_id = ${seller.id}))
    ORDER BY 3, 1 DESC, 2
  `;

  // Running balance, oldest first, then shown newest first.
  const timeline = entries
    .reduce<(Entry & { balance: number })[]>((acc, e) => {
      acc.push({ ...e, balance: (acc.at(-1)?.balance ?? 0) + Number(e.amount) });
      return acc;
    }, [])
    .reverse();
  const gross = entries.reduce((t, e) => t + Number(e.gross), 0);
  const owed = entries.filter((e) => e.kind === "report").reduce((t, e) => t + Number(e.amount), 0);
  const net = (k: Entry["kind"]) => entries.filter((e) => e.kind === k).reduce((t, e) => t - Number(e.amount), 0);
  const paid = net("payment");
  const expenses = net("expense");
  const due = owed - paid - expenses;

  return (
    <>
      <PageTitle sub={`${seller.name} pays ${supplier.name} the supplier's share of every sale.`}>Balance</PageTitle>
      <ErrorNote message={error} />
      {added && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">
          {added === "expense" ? "Expense added." : "Payment added."}
        </p>
      )}

      <div className="mb-3 rounded-lg border border-accent bg-accent-soft px-4 py-4">
        <div className="text-sm font-semibold text-muted">Balance due</div>
        <div className={`text-3xl font-extrabold tabular-nums ${due < 0 ? "text-danger" : ""}`}>{dollars(due)}</div>
        <div className="text-sm text-muted">
          {seller.name} → {supplier.name}
        </div>
      </div>
      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Gross sales" value={dollars(gross)} />
        <Tile label="Supplier share" value={dollars(owed)} />
        <Tile label="Paid" value={dollars(paid)} />
        <Tile label="Expenses" value={dollars(expenses)} />
      </div>

      <section id="add" className="mb-8 rounded-lg border border-line bg-white p-5">
        <h2 className="mb-1 text-base font-bold">Add to the ledger</h2>
        <p className="mb-4 text-sm text-muted">A payment, or an expense like rent, a return or a refund.</p>
        <form action={addEntry} className="grid gap-4 sm:grid-cols-2">
          <Choice
            name="kind"
            legend="What is it"
            options={[
              ["payment", "Payment", "Money was sent"],
              ["expense", "Expense", "Rent, return, refund, any charge"],
            ]}
          />
          <Choice
            name="effect"
            legend="Effect on the balance"
            options={[
              ["lower", "Lowers it", `${seller.name} owes less`],
              ["raise", "Raises it", `${seller.name} owes more`],
            ]}
          />
          <Field label="Amount" name="amount" required placeholder="1,250.00" />
          <Field label="Date" name="on" type="date" required defaultValue={todayIso()} />
          <div className="sm:col-span-2">
            <Field label="What it is for" name="reason" placeholder="Rent, Boggy Creek" />
          </div>
          <Field label="Covers from (optional)" name="period_from" type="date" />
          <Field label="Covers to (optional)" name="period_to" type="date" />
          <Field label="Confirmation number (optional)" name="confirmation" />
          <FileUpload label="Proof, PDF or photo (optional)" />
          <div className="sm:col-span-2">
            <Button>Add</Button>
          </div>
        </form>
      </section>

      <section>
        <h2 className="mb-3 text-base font-bold">History</h2>
        {timeline.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">
            No counted reports or ledger entries yet.
          </p>
        ) : (
          <ol className="overflow-hidden rounded-lg border border-line bg-white">
            {timeline.map((e) => (
              <li key={`${e.kind}${e.id}`} className="flex items-start justify-between gap-4 border-b border-line px-4 py-3 last:border-0">
                <div className="min-w-0 text-sm">
                  {e.kind === "report" ? (
                    <>
                      <Link href={`/sales/${e.id}`} className="font-semibold text-accent hover:underline">
                        Sales of {formatDate(e.on)}
                        {e.period_to && formatDate(e.period_to) !== formatDate(e.on) && ` to ${formatDate(e.period_to)}`}
                      </Link>
                      <p className="text-muted">Gross {dollars(Number(e.gross))} · supplier share</p>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold">
                        {e.kind === "expense" ? e.reason || "Expense" : "Payment"}
                        <span className="font-normal text-muted"> · {formatDate(e.on)}</span>
                      </p>
                      <p className="text-muted">
                        {[
                          e.kind === "payment" && e.reason ? e.reason : "",
                          period(e.period_from, e.period_to),
                          e.label ? `Confirmation ${e.label}` : "",
                          e.who ? `entered by ${e.who}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        {e.file_id && (
                          <>
                            {" · "}
                            <a href={`/api/files/${e.file_id}`} className="font-semibold text-accent hover:underline">
                              Proof
                            </a>
                          </>
                        )}
                      </p>
                    </>
                  )}
                </div>
                <div className="shrink-0 text-right text-sm tabular-nums">
                  <p className={`font-semibold ${Number(e.amount) > 0 ? "" : "text-accent"}`}>
                    {Number(e.amount) > 0 ? "+" : "−"}
                    {dollars(Math.abs(Number(e.amount)))}
                  </p>
                  <p className="text-muted">{dollars(e.balance)} due</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

/** "Oct 1 to Oct 30, 2026", one day, or "" when no period was given. */
function period(from: Date | null, to: Date | null): string {
  if (!from && !to) return "";
  const a = formatDate(from ?? to!);
  const b = formatDate(to ?? from!);
  return a === b ? `For ${a}` : `For ${a} to ${b}`;
}

/** Two big tap targets, one picked. Plain radios: works with no script. */
function Choice({ name, legend, options }: { name: string; legend: string; options: [string, string, string][] }) {
  return (
    <fieldset className="flex flex-col gap-1 text-sm">
      <legend className="mb-1 font-semibold">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map(([value, label, hint], i) => (
          <label
            key={value}
            className="flex min-h-11 cursor-pointer flex-col justify-center rounded-md border border-line px-3 py-2 has-[:checked]:border-accent has-[:checked]:bg-accent-soft"
          >
            <span className="flex items-center gap-2 font-semibold">
              <input type="radio" name={name} value={value} defaultChecked={i === 0} required className="accent-accent" />
              {label}
            </span>
            <span className="text-xs text-muted">{hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-white px-2.5 py-3 sm:px-3">
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="mt-1 text-base font-bold tabular-nums sm:text-lg">{value}</div>
    </div>
  );
}
