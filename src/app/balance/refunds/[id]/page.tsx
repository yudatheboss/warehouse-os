import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { dollars } from "@/lib/reports/money";
import { ChannelTag, formatDate } from "../../../ui";
import { Card } from "@/components/ui/card";

type Statement = {
  id: number;
  report_date: Date | null;
  period_end: string | null;
  report_label: string;
  supplier: string | null;
  seller: string | null;
  file_id: number | null;
};

type Line = {
  id: number;
  sold_on: Date | null;
  order_id: string;
  channel: string | null;
  listing_name: string;
  gross_cents: number;
  supplier_share_cents: number;
  seller_share_cents: number;
};

/**
 * One statement's refunds, on their own: what was refunded, who carries how
 * much, and the PDF that proves it. A lens on the statement's refund lines
 * (qty 0 or less), the same rows the Balance ledger sums.
 */
export default async function RefundPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const rid = Number((await params).id);
  if (!Number.isInteger(rid)) notFound();
  const sql = await db();

  const [r] = await sql<Statement[]>`
    SELECT r.id, r.report_date, r.parsed->'statement'->>'period_end' AS period_end, r.report_label,
           (SELECT name FROM companies WHERE id = r.supplier_company_id) AS supplier,
           (SELECT name FROM companies WHERE id = r.seller_company_id) AS seller,
           (SELECT f.id FROM files f WHERE f.owner_type = 'sales_report' AND f.owner_id = r.id AND f.archived_at IS NULL ORDER BY f.id LIMIT 1) AS file_id
    FROM sales_reports r WHERE r.id = ${rid} AND r.status = 'confirmed'
  `;
  if (!r) notFound();
  const lines = await sql<Line[]>`
    SELECT id, sold_on, order_id, channel, listing_name, gross_cents, supplier_share_cents, seller_share_cents
    FROM sale_lines WHERE report_id = ${rid} AND status = 'sold' AND qty <= 0
    ORDER BY sold_on NULLS LAST, line_no
  `;
  if (!lines.length) notFound();

  const total = lines.reduce((s, l) => s + Number(l.gross_cents), 0);
  const ours = lines.reduce((s, l) => s + Number(l.supplier_share_cents), 0);
  const theirs = lines.reduce((s, l) => s + Number(l.seller_share_cents), 0);
  const pct = total ? Math.round((100 * ours) / total) : 0;
  const from = r.report_date ? formatDate(r.report_date) : r.report_label;
  const to = r.period_end ? formatDate(r.period_end) : null;

  return (
    <>
      <Link href="/balance" className="mb-3 inline-block text-sm text-muted hover:text-ink">
        ← Balance
      </Link>
      <div className="mb-5">
        <p className="text-sm font-semibold text-muted">Refund</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{dollars(-total)}</h1>
        <p className="mt-1 text-sm text-muted">
          On the statement for {from}
          {to && to !== from ? ` to ${to}` : ""}
        </p>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3">
        <Card className="px-3 py-3">
          <div className="text-xs font-semibold text-muted">{r.supplier ?? "Supplier"} carries {pct}%</div>
          <div className="mt-1 text-xl font-bold tabular-nums">{dollars(-ours)}</div>
        </Card>
        <Card className="px-3 py-3">
          <div className="text-xs font-semibold text-muted">{r.seller ?? "Seller"} carries {100 - pct}%</div>
          <div className="mt-1 text-xl font-bold tabular-nums">{dollars(-theirs)}</div>
        </Card>
      </div>

      <h2 className="mb-3 text-base font-bold">
        {lines.length} {lines.length === 1 ? "item" : "items"}
      </h2>
      <ul className="mb-4 card overflow-hidden">
        {lines.map((l) => {
          const [what, why] = split(l.listing_name);
          return (
            <li key={l.id} className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 last:border-0">
              <div className="min-w-0 text-sm">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  {what}
                  {l.channel && <ChannelTag channel={l.channel} />}
                </div>
                <div className="text-xs text-muted">
                  {[
                    why,
                    l.order_id ? `Order ${l.order_id}` : "",
                    l.order_id && l.sold_on ? `sold ${formatDate(l.sold_on)}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <div className="shrink-0 text-right text-sm tabular-nums">
                <div className="font-semibold">{dollars(-Number(l.gross_cents))}</div>
                <div className="text-xs text-muted">{r.supplier ?? "Supplier"} {dollars(-Number(l.supplier_share_cents))}</div>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {r.file_id && (
          <a href={`/api/files/${r.file_id}`} target="_blank" className="font-semibold text-accent hover:underline">
            Open the statement PDF
          </a>
        )}
        <Link href={`/sales/${r.id}`} className="font-semibold text-accent hover:underline">
          The sales on this statement
        </Link>
      </p>
    </>
  );
}

/** "Refund: Vertuo Next (Machine Only), item damaged / defective" → ["Vertuo Next (Machine Only)", "Item damaged / defective"]. */
function split(name: string): [string, string] {
  const m = /^Refund:\s*(.+?),\s*([^,]+)$/.exec(name);
  if (!m) return [name, ""];
  return [m[1], m[2].charAt(0).toUpperCase() + m[2].slice(1)];
}
