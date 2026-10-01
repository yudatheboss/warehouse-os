import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parties } from "@/lib/companies";
import { dollars } from "@/lib/reports/money";
import { PageTitle, ErrorNote, Field, Button, formatDate, todayIso } from "../ui";
import { FileUpload } from "../files/FileUpload";
import { recordWire } from "./actions";

type Entry = {
  kind: "report" | "wire";
  id: number;
  on: Date;
  gross: number; // reports only
  amount: number; // + owed for a report, − paid for a wire
  label: string;
  file_id: number | null;
  who: string | null;
};

/**
 * One balance between the two parties. Each counted report adds the
 * supplier's share of what sold (the seller keeps theirs from the payouts);
 * each wire takes it down. Worked out from the reports and wires every time;
 * nothing stores a balance.
 */
export default async function BalancePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; wired?: string }>;
}) {
  const me = await requireUser();
  const { error, wired } = await searchParams;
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
           r.report_label AS label, NULL::int AS file_id, NULL AS who
    FROM sales_reports r LEFT JOIN sale_lines l ON l.report_id = r.id AND l.status = 'sold'
    WHERE r.status = 'confirmed' AND r.seller_company_id = ${seller.id} AND r.supplier_company_id = ${supplier.id}
    GROUP BY r.id
    UNION ALL
    SELECT 'wire', w.id, w.sent_on, 0, -w.amount_cents, w.confirmation,
           (SELECT f.id FROM files f WHERE f.owner_type = 'wire' AND f.owner_id = w.id AND f.archived_at IS NULL
            ORDER BY f.id LIMIT 1),
           u.name
    FROM wires w LEFT JOIN users u ON u.id = w.created_by
    WHERE w.voided_at IS NULL AND w.from_company_id = ${seller.id} AND w.to_company_id = ${supplier.id}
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
  const paid = entries.filter((e) => e.kind === "wire").reduce((t, e) => t - Number(e.amount), 0);
  const due = owed - paid;

  return (
    <>
      <PageTitle sub={`${seller.name} pays ${supplier.name} the supplier's share of every sale.`}>Balance</PageTitle>
      <ErrorNote message={error} />
      {wired && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">Wire recorded.</p>
      )}

      <div className="mb-3 rounded-lg border border-accent bg-accent-soft px-4 py-4">
        <div className="text-sm font-semibold text-muted">Balance due</div>
        <div className={`text-3xl font-extrabold tabular-nums ${due < 0 ? "text-danger" : ""}`}>{dollars(due)}</div>
        <div className="text-sm text-muted">
          {seller.name} → {supplier.name}
        </div>
      </div>
      <div className="mb-8 grid grid-cols-3 gap-3">
        <Tile label="Gross sales" value={dollars(gross)} />
        <Tile label="Supplier share" value={dollars(owed)} />
        <Tile label="Wired" value={dollars(paid)} />
      </div>

      <section className="mb-8 rounded-lg border border-line bg-white p-5">
        <h2 className="mb-1 text-base font-bold">Record a wire</h2>
        <p className="mb-4 text-sm text-muted">
          From {seller.name} to {supplier.name}.
        </p>
        <form action={recordWire} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <FileUpload label="Wire PDF" />
          </div>
          <Field label="Amount" name="amount" required placeholder="1,250.00" />
          <Field label="Date" name="sent_on" type="date" required defaultValue={todayIso()} />
          <Field label="Confirmation number (if any)" name="confirmation" />
          <div className="flex items-end">
            <Button>Record wire</Button>
          </div>
        </form>
      </section>

      <section>
        <h2 className="mb-3 text-base font-bold">History</h2>
        {timeline.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">
            No counted reports or wires yet.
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
                      </Link>
                      <p className="text-muted">Gross {dollars(Number(e.gross))} · supplier share</p>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold">Wire of {formatDate(e.on)}</p>
                      <p className="text-muted">
                        {[e.label ? `Confirmation ${e.label}` : "", e.who ? `entered by ${e.who}` : ""].filter(Boolean).join(" · ")}
                        {e.file_id && (
                          <>
                            {" · "}
                            <a href={`/api/files/${e.file_id}`} className="font-semibold text-accent hover:underline">
                              PDF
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

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-white px-2.5 py-3 sm:px-3">
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="mt-1 text-base font-bold tabular-nums sm:text-lg">{value}</div>
    </div>
  );
}
