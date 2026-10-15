/**
 * What every sales-report reader produces, whatever the file looked like.
 * A new format (a CSV from the same software, a different seller's PDF) is a
 * new reader returning this same shape; everything after reading — checks,
 * review, matching, confirming — stays the same.
 *
 * Money is in whole cents. Dates are YYYY-MM-DD.
 */

export type ReportHeader = {
  title: string; // "ACME SUPPLY - SALES SETTLEMENT"
  supplierName: string; // as printed: "acme supply"
  reportLabel: string; // "Tue, Sep 15, 2026 / All shops / 6 selected SKUs across 6 listings"
  reportDate: string | null;
  generatedOn: string | null;
  splitPct: number | null; // the supplier's share of gross, e.g. 50
  grossCents: number;
  units: number;
  orders: number;
  avgSaleCents: number;
  supplierPayoutCents: number;
  sellerShareCents: number;
};

/** A row of the report's own per-product summary (page 1). */
export type SummaryRow = {
  rowNo: number;
  listingName: string;
  qty: number;
  avgCents: number;
  revenueCents: number;
  supplierCents: number;
  sellerCents: number;
};

export type ReportLine = {
  lineNo: number;
  soldOn: string | null;
  orderId: string; // without any "..." the file added
  orderIdTruncated: boolean;
  channel: "tiktok" | "whatnot" | null;
  channelSource: string; // how channel was decided
  listingName: string; // as printed on the line (may be cut off)
  listingNameFull: string; // the full name, from the summary when the line's was cut off
  qty: number;
  unitPriceCents: number;
  grossCents: number;
  supplierCents: number;
  sellerCents: number;
  /** Set only when the printed seller half was rounded up as well (see the odd-cent rule): what was printed. */
  sellerCentsPrinted?: number;
  /** Set only when the odd-cent rule gave the supplier the smaller half: what was printed. */
  supplierCentsPrinted?: number;
};

export type Check = { label: string; ok: boolean; detail: string };

export type ParsedReport = {
  format: string;
  formatVersion: number;
  header: ReportHeader;
  summary: SummaryRow[];
  lines: ReportLine[];
  checks: Check[];
  allChecksPass: boolean;
};
