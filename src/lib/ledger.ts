import type { Sql } from "./db";
import type { Company } from "./companies";

/**
 * The one balance between the two companies, as a ledger. Each counted
 * report adds the supplier's share of what sold, in full; refunds and other
 * deductions printed on a statement (its lines with no units) follow as their
 * own entry, so sales are never shown already netted. Every other line is an entry
 * in wires. The balance is what the seller owes the supplier, and the seller
 * holds the money from every sale: a payment either way lowers it (the seller
 * paid, or kept it back), anything the supplier owes the seller (rent, its
 * share of a refund) lowers it, and only a charge the seller owes the supplier
 * raises it. See HANDOFF.md, "How the balance works". Worked out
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
  file_id: number | null; // the payment itself (bank screenshot), or the statement PDF
  receipt_id: number | null; // the supplier's confirmation that it arrived
  share_pct: number | null; // the supplier's part of a shared entry (a refund)
  full: number; // the whole entry, before the share
  who: string | null;
  from_name: string | null;
  to_name: string | null;
  added_at: Date; // when it was put in the app: a statement uploaded or sent, a payment recorded
};

export async function ledger(sql: Sql, seller: Company, supplier: Company): Promise<LedgerEntry[]> {
  return sql<LedgerEntry[]>`
    SELECT 'report' AS kind, r.id, coalesce(r.report_date, r.confirmed_at::date) AS on,
           coalesce(sum(l.gross_cents) FILTER (WHERE l.qty > 0), 0)::bigint AS gross,
           coalesce(sum(l.supplier_share_cents) FILTER (WHERE l.qty > 0), 0)::bigint AS amount,
           r.report_label AS label, '' AS reason, NULL::date AS period_from,
           (r.parsed->'statement'->>'period_end')::date AS period_to,
           NULL::int AS file_id, NULL::int AS receipt_id, NULL::smallint AS share_pct, 0::bigint AS full, NULL AS who, NULL AS from_name, NULL AS to_name, r.created_at AS added_at
    FROM sales_reports r LEFT JOIN sale_lines l ON l.report_id = r.id AND l.status = 'sold'
    WHERE r.status = 'confirmed' AND r.seller_company_id = ${seller.id} AND r.supplier_company_id = ${supplier.id}
    GROUP BY r.id
    -- A statement of refunds only (a refund log) is shown by its refund line alone.
    HAVING count(l.id) FILTER (WHERE l.qty > 0) > 0
    UNION ALL
    SELECT 'refund', r.id, coalesce(r.report_date, r.confirmed_at::date), sum(l.gross_cents)::bigint,
           sum(l.supplier_share_cents)::bigint, r.report_label,
           -- A short label; the lines themselves are on the refund's own page.
           CASE WHEN count(*) = 1 THEN min(l.listing_name) ELSE count(*) || ' items' END,
           NULL::date, (r.parsed->'statement'->>'period_end')::date,
           (SELECT f.id FROM files f WHERE f.owner_type = 'sales_report' AND f.owner_id = r.id AND f.archived_at IS NULL ORDER BY f.id LIMIT 1),
           NULL::int,
           CASE WHEN sum(l.gross_cents) <> 0 THEN round(100.0 * sum(l.supplier_share_cents) / sum(l.gross_cents))::smallint END,
           -sum(l.gross_cents)::bigint, NULL, NULL, NULL, r.created_at
    FROM sales_reports r JOIN sale_lines l ON l.report_id = r.id AND l.status = 'sold' AND l.qty <= 0
    WHERE r.status = 'confirmed' AND r.seller_company_id = ${seller.id} AND r.supplier_company_id = ${supplier.id}
    GROUP BY r.id
    UNION ALL
    SELECT w.kind, w.id, w.sent_on, 0,
           -- The balance is what the seller owes the supplier. The seller collects every
           -- sale, so anything the supplier pays or owes the seller (rent, its share of a
           -- refund, a payment) is kept back by the seller and lowers the balance, and so
           -- does any payment from the seller. Only a charge the seller owes the supplier
           -- raises it. share_pct: the supplier's part of the entry (a 50/50 refund).
           round(w.amount_cents * coalesce(w.share_pct, 100) / 100.0)::bigint
             * CASE WHEN w.kind = 'expense' AND w.from_company_id = ${seller.id} THEN 1 ELSE -1 END,
           w.confirmation, concat_ws(' · ', nullif(w.reason, ''), nullif(w.note, '')), w.period_from, w.period_to,
           (SELECT f.id FROM files f WHERE f.owner_type = 'wire' AND f.owner_id = w.id AND f.archived_at IS NULL
            ORDER BY f.id LIMIT 1),
           (SELECT f.id FROM files f WHERE f.owner_type = 'wire_receipt' AND f.owner_id = w.id AND f.archived_at IS NULL
            ORDER BY f.id DESC LIMIT 1),
           w.share_pct, w.amount_cents,
           u.name, fc.name, tc.name, w.created_at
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

/**
 * Green or red, from the supplier's side: money earned or received is green
 * (a share of sales, a payment from the seller, a charge the seller owes);
 * money given back or owed out is red (refunds, rent, a payment the other way).
 */
export function tone(e: LedgerEntry, sellerName: string): "in" | "out" {
  if (e.kind === "report") return "in";
  if (e.kind === "refund") return "out";
  if (e.kind === "payment") return e.from_name === sellerName ? "in" : "out";
  return Number(e.amount) > 0 ? "in" : "out";
}

/** A payment or other entry with nothing attached: no bank record and no receipt. */
export function needsProof(e: LedgerEntry): boolean {
  return (e.kind === "payment" || e.kind === "expense") && !e.file_id && !e.receipt_id;
}

export type Rhythm = { every: number; since: number; late: number } | null;

/**
 * How often the seller pays, and whether the next payment is overdue. "every"
 * is the median gap between its last eight payments, in days; "late" is how
 * many days past that the newest payment is (0 when not late). Null until
 * there are three payments to measure from.
 */
export function rhythm(entries: LedgerEntry[], sellerName: string, today: string): Rhythm {
  const DAY = 86_400_000;
  const days = entries
    .filter((e) => e.kind === "payment" && e.from_name === sellerName)
    .map((e) => Math.round(new Date(e.on).getTime() / DAY));
  const uniq = [...new Set(days)].sort((a, b) => a - b).slice(-9);
  if (uniq.length < 3) return null;
  const gaps = uniq.slice(1).map((d, i) => d - uniq[i]).sort((a, b) => a - b);
  const every = gaps[Math.floor(gaps.length / 2)];
  const since = Math.round(new Date(today).getTime() / DAY) - uniq.at(-1)!;
  // Two days of grace: a payment sent on a Monday instead of a Friday is not late.
  return { every, since, late: Math.max(0, since - every - 2) };
}
