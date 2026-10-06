import type { Sql } from "./db";
import type { Company } from "./companies";

/**
 * The one balance between the two companies, as a ledger. Each counted
 * report adds the supplier's share of what sold, in full; refunds and other
 * deductions printed on a statement (its lines with no units) follow as their
 * own entry, so sales are never shown already netted. Every other line is an entry
 * in wires: a payment (money moved: from seller to supplier lowers the
 * balance) or a charge (rent, a return, a refund, shipping: From owes To, so
 * from supplier to seller lowers the balance). Worked out
 * every time; nothing stores a balance.
 */
/** What an entry can be for. Payment is money that moved; the rest are expenses. */
export const PURPOSES = ["Payment", "Rent", "Return", "Refund", "Shipping", "Other"] as const;

export type LedgerEntry = {
  kind: "report" | "refund" | "payment" | "expense";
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
  from_name: string | null;
  to_name: string | null;
};

export async function ledger(sql: Sql, seller: Company, supplier: Company): Promise<LedgerEntry[]> {
  return sql<LedgerEntry[]>`
    SELECT 'report' AS kind, r.id, coalesce(r.report_date, r.confirmed_at::date) AS on,
           coalesce(sum(l.gross_cents) FILTER (WHERE l.qty > 0), 0)::bigint AS gross,
           coalesce(sum(l.supplier_share_cents) FILTER (WHERE l.qty > 0), 0)::bigint AS amount,
           r.report_label AS label, '' AS reason, NULL::date AS period_from,
           (r.parsed->'statement'->>'period_end')::date AS period_to,
           NULL::int AS file_id, NULL AS who, NULL AS from_name, NULL AS to_name
    FROM sales_reports r LEFT JOIN sale_lines l ON l.report_id = r.id AND l.status = 'sold'
    WHERE r.status = 'confirmed' AND r.seller_company_id = ${seller.id} AND r.supplier_company_id = ${supplier.id}
    GROUP BY r.id
    UNION ALL
    SELECT 'refund', r.id, coalesce(r.report_date, r.confirmed_at::date), sum(l.gross_cents)::bigint,
           sum(l.supplier_share_cents)::bigint, r.report_label, string_agg(l.listing_name, ' · ' ORDER BY l.line_no),
           NULL::date, (r.parsed->'statement'->>'period_end')::date, NULL::int, NULL, NULL, NULL
    FROM sales_reports r JOIN sale_lines l ON l.report_id = r.id AND l.status = 'sold' AND l.qty <= 0
    WHERE r.status = 'confirmed' AND r.seller_company_id = ${seller.id} AND r.supplier_company_id = ${supplier.id}
    GROUP BY r.id
    UNION ALL
    SELECT w.kind, w.id, w.sent_on, 0,
           -- A payment is money that moved: seller to supplier lowers what the seller owes.
           -- A charge (rent, return, refund, shipping, other) is owed by From to To: the
           -- supplier owing the seller lowers what the seller owes; the other way raises it.
           CASE WHEN (w.kind = 'payment') = (w.from_company_id = ${seller.id}) THEN -w.amount_cents ELSE w.amount_cents END,
           w.confirmation, concat_ws(' · ', nullif(w.reason, ''), nullif(w.note, '')), w.period_from, w.period_to,
           (SELECT f.id FROM files f WHERE f.owner_type = 'wire' AND f.owner_id = w.id AND f.archived_at IS NULL
            ORDER BY f.id LIMIT 1),
           u.name, fc.name, tc.name
    FROM wires w LEFT JOIN users u ON u.id = w.created_by
    JOIN companies fc ON fc.id = w.from_company_id JOIN companies tc ON tc.id = w.to_company_id
    WHERE w.voided_at IS NULL
      AND ((w.from_company_id = ${seller.id} AND w.to_company_id = ${supplier.id})
        OR (w.from_company_id = ${supplier.id} AND w.to_company_id = ${seller.id}))
    ORDER BY 3, 1 DESC, 2
  `;
}

export type LedgerTotals = { gross: number; share: number; refunds: number; paid: number; other: number; due: number };

/** Share of sales in full, refunds off statements, net payments, net other entries and what is due. */
export function totals(entries: LedgerEntry[]): LedgerTotals {
  const sum = (k: LedgerEntry["kind"]) => entries.filter((e) => e.kind === k).reduce((t, e) => t + Number(e.amount), 0);
  const share = sum("report");
  const refunds = -sum("refund");
  const paid = -sum("payment");
  const other = -sum("expense");
  const gross = entries.filter((e) => e.kind === "report").reduce((t, e) => t + Number(e.gross), 0);
  return { gross, share, refunds, paid, other, due: share - refunds - paid - other };
}
