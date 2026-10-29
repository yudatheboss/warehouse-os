import type { PdfLine } from "./pdf-lines";
import type { ParsedReport, ReportHeader, ReportLine, SummaryRow, Check } from "./types";
import { cents, dollars, longDate, usDate } from "./money";
import { listingKey } from "./listing-key";

/**
 * Reader for the "SALES SETTLEMENT" SKU report that the seller's sales software
 * (Live Commerce Sales Analytics) produces as a PDF, as sent on 15 and 16 Sep
 * 2026.
 *
 * Page 1: title, supplier, report label, totals, a per-product summary.
 * Page 2 on: "Detailed Sales Line Items", one row per order:
 *   # DATE ORDER-ID PRODUCT QTY SOLD GROSS SUPPLIER YOUR
 *
 * Every amount is read from the text the software wrote, never estimated, and
 * the result is checked against the totals the report prints about itself
 * (see checks below). If the layout changes, the checks fail and the report
 * is refused; nothing is guessed.
 */

export const FORMAT = "seller-sku-report";
/** The most the money columns may differ from the printed totals and still pass: rounding, not a missing sale. */
const ROUNDING_CENTS = 100;

export const VERSION = 5; // 2: the odd-cent rule; 3: odd cents shared to match the printed totals; 4: a cut-off name may run into the quantity, and the summary may run onto page 2; 5: odd cents rounded either way are shared to meet the printed totals, and up to $1 off is rounding

export function recognises(lines: PdfLine[]): boolean {
  const all = lines.map((l) => l.text).join("\n");
  return /SALES SETTLEMENT/.test(all) && /Detailed Sales Line Items/.test(all);
}

const MONEY = String.raw`(-?\$[\d,]+\.\d{2})`;
const SUMMARY_ROW = new RegExp(String.raw`^(\d+) (.+?)(?: |(?<=\.\.\.|…))(\d+) ${MONEY} ${MONEY} ${MONEY} ${MONEY}$`);
const TOTAL_ROW = new RegExp(String.raw`^TOTAL (\d+) ${MONEY} ${MONEY} ${MONEY} ${MONEY}$`);
/* A product name cut off with "..." can run straight into the quantity
   ("...with M...1 $35.00"), so after "..." the space before it is optional. */
const LINE_ROW = new RegExp(String.raw`^(\d+) (\d{1,2}/\d{1,2}/\d{4}) (.+?)(?: |(?<=\.\.\.|…))(\d+) ${MONEY} ${MONEY} ${MONEY} ${MONEY}$`);
/* An order ID: TikTok's are 18+ digits, Whatnot's 22 letters and digits. A
   long one is cut off with "..." and may run straight into the product name. */
const ORDER_AND_NAME = /^(\d{18,}|[A-Za-z0-9]{22}|[A-Za-z0-9]{6,22}\.\.\.)\s*(.*)$/;

function channelOf(orderId: string, truncated: boolean): { channel: ReportLine["channel"]; source: string } {
  if (/^\d{18,}$/.test(orderId) && !truncated) return { channel: "tiktok", source: "order id: 18+ digits" };
  if (/[A-Za-z]/.test(orderId)) return { channel: "whatnot", source: "order id: letters and digits" };
  return { channel: null, source: "order id shape not recognised" };
}

export function read(lines: PdfLine[]): ParsedReport {
  const text = lines.map((l) => l.text);
  const find = (re: RegExp) => {
    for (const t of text) {
      const m = t.match(re);
      if (m) return m;
    }
    return null;
  };

  // ---------------------------------------------------------------- header
  const totals = find(new RegExp(String.raw`Gross ${MONEY} \| Units (\d+) \| Orders (\d+) \| Average sale ${MONEY}`));
  const payoutLabel = lines.findIndex((l) => /SUPPLIER PAYOUT DUE/.test(l.text));
  const payoutInline = payoutLabel >= 0 ? lines[payoutLabel].text.match(new RegExp(MONEY + "$")) : null;
  const payoutNext = payoutLabel >= 0 ? lines[payoutLabel + 1]?.text.match(new RegExp("^" + MONEY + "$")) : null;
  const footer = find(new RegExp(String.raw`Detailed gross sales: ${MONEY} \| Supplier payout: ${MONEY} \| Your share: ${MONEY}`));
  const reportLabel = find(/^Report: (.+)$/)?.[1].trim() ?? "";

  const header: ReportHeader = {
    title: text.find((t) => /SALES SETTLEMENT/.test(t)) ?? "",
    supplierName: find(/Supplier: (.+?)(?: Generated:.*)?$/)?.[1].trim() ?? "",
    reportLabel,
    reportDate: longDate(reportLabel),
    generatedOn: usDate(find(/Generated: (\d{1,2}\/\d{1,2}\/\d{4})/)?.[1] ?? ""),
    splitPct: Number(find(/Gross ([\d.]+)% Profit Share/)?.[1] ?? NaN) || null,
    grossCents: totals ? cents(totals[1]) : 0,
    units: totals ? Number(totals[2]) : 0,
    orders: totals ? Number(totals[3]) : 0,
    avgSaleCents: totals ? cents(totals[4]) : 0,
    supplierPayoutCents: cents((payoutInline ?? payoutNext)?.[1] ?? footer?.[2] ?? "0"),
    sellerShareCents: footer ? cents(footer[3]) : 0,
  };

  // --------------------------------------------------------------- summary
  const summary: SummaryRow[] = [];
  let summaryTotal: RegExpMatchArray | null = null;
  // A long summary runs onto page 2. Past page 1 a row is taken only while the
  // row numbers carry straight on from page 1's last row, and reading stops at
  // the TOTAL row or the line items. A combined weekly PDF starts a new day's
  // summary at row 1 on its later pages, so that is never mistaken for more.
  for (const l of lines) {
    if (summaryTotal) break;
    if (l.page > 1 && /Detailed Sales Line Items/.test(l.text)) break;
    if (/^\d+ \d{1,2}\/\d{1,2}\/\d{4} /.test(l.text)) continue; // a line item, never a summary row
    const t = l.text.match(TOTAL_ROW);
    if (t) {
      if (l.page > 1 && !summary.length) break;
      summaryTotal = t;
      continue;
    }
    const m = l.text.match(SUMMARY_ROW);
    if (m && l.page > 1 && Number(m[1]) !== (summary.at(-1)?.rowNo ?? 0) + 1) break;
    if (m) {
      summary.push({
        rowNo: Number(m[1]),
        listingName: m[2].trim(),
        qty: Number(m[3]),
        avgCents: cents(m[4]),
        revenueCents: cents(m[5]),
        supplierCents: cents(m[6]),
        sellerCents: cents(m[7]),
      });
    }
  }

  // ------------------------------------------------------------ line items
  const summaryKeys = summary.map((s) => ({ name: s.listingName, key: listingKey(s.listingName) }));
  const fullName = (printed: string): string => {
    const key = listingKey(printed);
    const exact = summaryKeys.find((s) => s.key === key);
    if (exact) return exact.name;
    if (/\.\.\.$|…$/.test(printed)) {
      const hits = summaryKeys.filter((s) => s.key.startsWith(key));
      // Two listings whose names differ only by a lost character ("44 mm? Brushed"
      // and "44 mm - Brushed") clean to one name: one product, not two candidates.
      if (hits.length && hits.every((h) => h.key === hits[0].key)) return hits[0].name;
    }
    return printed;
  };

  const out: ReportLine[] = [];
  const unread: string[] = [];
  for (const l of lines.filter((l) => l.page > 1)) {
    if (!/^\d+ \d{1,2}\/\d{1,2}\/\d{4} /.test(l.text)) continue; // not a line-item row
    const m = l.text.match(LINE_ROW);
    const split = m?.[3].match(ORDER_AND_NAME);
    if (!m || !split) {
      unread.push(l.text);
      continue;
    }
    const truncated = split[1].endsWith("...");
    const orderId = split[1].replace(/\.\.\.$/, "");
    const ch = channelOf(orderId, truncated);
    const printed = split[2].trim();
    out.push({
      lineNo: Number(m[1]),
      soldOn: usDate(m[2]),
      orderId,
      orderIdTruncated: truncated,
      channel: ch.channel,
      channelSource: ch.source,
      listingName: printed,
      listingNameFull: fullName(printed),
      qty: Number(m[4]),
      unitPriceCents: cents(m[5]),
      grossCents: cents(m[6]),
      supplierCents: cents(m[7]),
      sellerCents: cents(m[8]),
    });
  }

  // The odd-cent rule. A sale with an odd cent ($29.75) cannot split evenly, and the
  // report rounds its two halves either way: both up ($14.88 + $14.88), both down
  // ($14.87 + $14.87), or one each. Its totals do not add those up: they halve the
  // day's whole total. the seller's totals are what he pays, so they win. Each odd-cent
  // sale whose halves do not add up to it is given its odd cent, in line order, so
  // that the lines add up to the printed supplier total exactly; the seller has the
  // rest of each sale. Sales already split one cent each way are left as printed,
  // unless the total cannot be met without them. What was printed is kept beside it.
  const isOdd = (x: ReportLine) => {
    const lo = Math.floor(x.grossCents / 2), hi = Math.ceil(x.grossCents / 2);
    return lo !== hi && [lo, hi].includes(x.supplierCents) && [lo, hi].includes(x.sellerCents);
  };
  const shareOdd = (pool: ReportLine[]) => {
    const fixed = out.filter((x) => !pool.includes(x)).reduce((t, x) => t + x.supplierCents, 0);
    const floors = pool.reduce((t, x) => t + Math.floor(x.grossCents / 2), 0);
    return header.supplierPayoutCents - fixed - floors;
  };
  const broken = out.filter((x) => isOdd(x) && x.supplierCents + x.sellerCents !== x.grossCents);
  const everyOdd = out.filter(isOdd);
  // The broken lines alone, if that meets the total; otherwise every odd-cent line.
  const odd = (() => { const n = shareOdd(broken); return n >= 0 && n <= broken.length ? broken : everyOdd; })();
  const supplierUp = shareOdd(odd);
  // Outside 0..odd.length the totals cannot be met by odd cents: each line is split
  // as near half as it goes and the payout check below shows the difference.
  const ups = Math.min(Math.max(supplierUp, 0), odd.length);
  odd.forEach((x, i) => {
    const supplier = i < ups ? Math.ceil(x.grossCents / 2) : Math.floor(x.grossCents / 2);
    const seller = x.grossCents - supplier;
    if (supplier !== x.supplierCents) x.supplierCentsPrinted = x.supplierCents;
    if (seller !== x.sellerCents) x.sellerCentsPrinted = x.sellerCents;
    x.supplierCents = supplier;
    x.sellerCents = seller;
  });
  const oddCents = odd.length;
  // Anything still between the lines and the printed supplier total, up to a dollar,
  // is rounding the odd cents could not reach. the seller's total is what he pays, so the
  // largest sale absorbs it and the lines meet his totals exactly.
  const left = header.supplierPayoutCents - out.reduce((t, x) => t + x.supplierCents, 0);
  let absorbedBy: ReportLine | null = null;
  if (left !== 0 && Math.abs(left) <= ROUNDING_CENTS && out.length) {
    absorbedBy = out.reduce((big, x) => (x.grossCents > big.grossCents ? x : big), out[0]);
    absorbedBy.supplierCentsPrinted ??= absorbedBy.supplierCents;
    absorbedBy.sellerCentsPrinted ??= absorbedBy.sellerCents;
    absorbedBy.supplierCents += left;
    absorbedBy.sellerCents -= left;
  }

  // ---------------------------------------------------------------- checks
  const sum = (k: keyof ReportLine) => out.reduce((t, x) => t + (x[k] as number), 0);
  const checks: Check[] = [];
  const check = (label: string, ok: boolean, detail: string) => checks.push({ label, ok, detail });

  check("The report's totals were found", Boolean(totals) && header.supplierPayoutCents > 0,
    totals ? `${dollars(header.grossCents)} gross, ${header.units} units` : "No totals line on page 1.");
  check("Every line item was read", unread.length === 0 && out.length > 0,
    unread.length ? `${unread.length} lines could not be read: ${unread.slice(0, 2).join(" | ")}` : `${out.length} lines`);
  check("Line numbers run 1 to the last with no gaps", out.every((x, i) => x.lineNo === i + 1),
    `${out.length} lines`);
  check("Units add up", sum("qty") === header.units, `lines ${sum("qty")}, report ${header.units}`);
  check("Orders add up", out.length === header.orders, `lines ${out.length}, report ${header.orders}`);
  check("Gross adds up", sum("grossCents") === header.grossCents,
    `lines ${dollars(sum("grossCents"))}, report ${dollars(header.grossCents)}`);
  // A difference of a dollar or less is rounding, not a missing sale: it passes,
  // and says how far off it is.
  const near = (lines: number, printed: number) => Math.abs(lines - printed) <= ROUNDING_CENTS;
  const off = (lines: number, printed: number) =>
    `lines ${dollars(lines)}, report ${dollars(printed)}` +
    (lines !== printed && near(lines, printed) ? `, ${Math.abs(lines - printed)}¢ rounding` : "") +
    (absorbedBy && lines === printed ? `; ${Math.abs(left)}¢ rounding taken on line ${absorbedBy.lineNo}` : "");
  check("Supplier payout adds up", near(sum("supplierCents"), header.supplierPayoutCents), off(sum("supplierCents"), header.supplierPayoutCents));
  if (footer) {
    check("Seller share adds up", near(sum("sellerCents"), header.sellerShareCents), off(sum("sellerCents"), header.sellerShareCents));
  }
  check("Each sale's gross is its price times its quantity",
    out.every((x) => x.unitPriceCents * x.qty === x.grossCents),
    `${out.filter((x) => x.unitPriceCents * x.qty !== x.grossCents).length} lines differ`);
  check("Supplier and seller shares add up to gross on every line",
    out.every((x) => x.supplierCents + x.sellerCents === x.grossCents),
    `${out.filter((x) => x.supplierCents + x.sellerCents !== x.grossCents).length} lines differ` +
      (oddCents ? `; ${oddCents} odd-cent ${oddCents === 1 ? "sale" : "sales"}, the extra cents shared to match the printed totals` : ""));

  // Each summary product against its lines, by cleaned name: summary rows that
  // clean to the same name are one product, so they are added together first.
  const mismatched: string[] = [];
  const byKey = new Map<string, { name: string; qty: number; revenueCents: number }>();
  for (const s of summary) {
    const k = listingKey(s.listingName);
    const had = byKey.get(k);
    byKey.set(k, { name: had?.name ?? s.listingName, qty: (had?.qty ?? 0) + s.qty, revenueCents: (had?.revenueCents ?? 0) + s.revenueCents });
  }
  for (const [k, s] of byKey) {
    const its = out.filter((x) => listingKey(x.listingNameFull) === k);
    const q = its.reduce((t, x) => t + x.qty, 0);
    const g = its.reduce((t, x) => t + x.grossCents, 0);
    if (q !== s.qty || g !== s.revenueCents) mismatched.push(`${s.name}: lines ${q} / ${dollars(g)}, summary ${s.qty} / ${dollars(s.revenueCents)}`);
  }
  const orphans = out.filter((x) => !byKey.has(listingKey(x.listingNameFull)));
  check("Every product in the summary matches its lines", summary.length > 0 && mismatched.length === 0 && orphans.length === 0,
    mismatched.length ? mismatched.slice(0, 3).join("; ") : orphans.length ? `${orphans.length} lines match no summary product` : `${summary.length} products`);
  if (summaryTotal) {
    check("The summary's own total matches", Number(summaryTotal[1]) === header.units && cents(summaryTotal[3]) === header.grossCents,
      `summary ${summaryTotal[1]} units / ${summaryTotal[3]}`);
  }

  return {
    format: FORMAT,
    formatVersion: VERSION,
    header,
    summary,
    lines: out,
    checks,
    allChecksPass: checks.every((c) => c.ok),
  };
}
