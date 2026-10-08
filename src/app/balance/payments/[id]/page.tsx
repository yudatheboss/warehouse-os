import Link from "next/link";
import { notFound } from "next/navigation";
import { canEdit, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { dollars } from "@/lib/reports/money";
import { AttachButton } from "../../../files/AttachButton";
import { formatDate } from "../../../ui";
import { PdfPages } from "./PdfPages";

type Entry = {
  id: number;
  kind: string;
  sent_on: Date;
  amount_cents: number;
  share_pct: number | null;
  confirmation: string;
  reason: string;
  note: string;
  period_from: Date | null;
  period_to: Date | null;
  from_name: string;
  to_name: string;
  created_at: Date;
  who: string | null;
};

type Doc = { id: number; filename: string; content_type: string | null };

/**
 * One ledger entry: the payment itself (the bank screenshot or slip the payer
 * sent) shown in full, and beside it the receipt sent back confirming it
 * arrived. Both are ordinary files on the wire: owner_type 'wire' and
 * 'wire_receipt'.
 */
export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const edit = canEdit(await requireUser());
  const wid = Number((await params).id);
  if (!Number.isInteger(wid)) notFound();
  const sql = await db();
  const [w] = await sql<Entry[]>`
    SELECT w.id, w.kind, w.sent_on, w.amount_cents, w.share_pct, w.confirmation, w.reason, w.note,
           w.period_from, w.period_to, fc.name AS from_name, tc.name AS to_name,
           w.created_at, u.name AS who
    FROM wires w LEFT JOIN users u ON u.id = w.created_by JOIN companies fc ON fc.id = w.from_company_id JOIN companies tc ON tc.id = w.to_company_id
    WHERE w.id = ${wid} AND w.voided_at IS NULL
  `;
  if (!w) notFound();
  const docs = await sql<(Doc & { owner_type: string })[]>`
    SELECT id, filename, content_type, owner_type FROM files
    WHERE owner_type IN ('wire', 'wire_receipt') AND owner_id = ${wid} AND archived_at IS NULL
    ORDER BY id
  `;
  const payment = docs.filter((d) => d.owner_type === "wire");
  const receipt = docs.filter((d) => d.owner_type === "wire_receipt").slice(-1);
  const title = w.kind === "payment" ? "Payment" : w.reason || "Entry";
  const facts = [
    formatDate(w.sent_on),
    `${w.from_name} → ${w.to_name}`,
    w.confirmation ? `Confirmation ${w.confirmation}` : "",
    w.share_pct !== null && w.share_pct !== 100 ? `${w.share_pct}% counts` : "",
    w.period_from ? `For ${formatDate(w.period_from)} to ${formatDate(w.period_to ?? w.period_from)}` : "",
    `Added ${formatDate(w.created_at)}${w.who ? ` by ${w.who}` : ""}`,
  ].filter(Boolean);

  return (
    <>
      <Link href="/balance" className="mb-3 inline-block text-sm text-muted hover:text-ink">
        ← Balance
      </Link>
      <div className="mb-5">
        <p className="text-sm font-semibold text-muted">{title}</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{dollars(Number(w.amount_cents))}</h1>
        <p className="mt-1 text-sm text-muted">{facts.join(" · ")}</p>
        {w.note && <p className="mt-1 text-sm">{w.note}</p>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section heading={w.kind === "payment" ? "The payment" : "Proof"} sub={`Sent by ${w.from_name}`}>
          {payment.length ? (
            payment.map((d) => <DocView key={d.id} doc={d} />)
          ) : (
            <Empty>
              {edit ? <AttachButton owner="wire" id={w.id} label="Attach the payment" /> : "None attached."}
            </Empty>
          )}
        </Section>
        <Section heading="Receipt" sub={`Sent back by ${w.to_name}`}>
          {receipt.length ? (
            receipt.map((d) => <DocView key={d.id} doc={d} />)
          ) : (
            <Empty>
              {edit ? <AttachButton owner="wire_receipt" id={w.id} label="Attach the receipt" /> : "None attached."}
            </Empty>
          )}
        </Section>
      </div>
    </>
  );
}

function Section({ heading, sub, children }: { heading: string; sub: string; children: React.ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <header className="px-4 pb-2 pt-4">
        <h2 className="text-base font-bold">{heading}</h2>
        <p className="text-xs text-muted">{sub}</p>
      </header>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-4 pb-6 pt-2 text-sm">{children}</div>;
}

/** The document itself, on the page: a picture as a picture, a PDF in a frame. */
function DocView({ doc }: { doc: Doc }) {
  const src = `/api/files/${doc.id}`;
  const image = (doc.content_type ?? "").startsWith("image/");
  return (
    <div className="border-t border-line">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={doc.filename} className="block w-full bg-ground" />
      ) : (
        <PdfPages src={src} name={doc.filename} />
      )}
      <a href={src} target="_blank" className="block px-4 py-3 text-sm font-semibold text-accent hover:underline">
        Open {image ? "the picture" : "the PDF"}
      </a>
    </div>
  );
}
