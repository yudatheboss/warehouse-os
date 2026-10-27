/**
 * Which failed checks stop a report being counted, and which a person may
 * count past.
 *
 * Blocking: the app does not have every sale (a line it could not read, a gap
 * in the line numbers, no totals at all). Counting would count the wrong sales.
 *
 * Everything else is the report's own arithmetic: every sale was read, but the
 * printed totals or summary do not agree with them. The app counts the sales
 * line by line, so an editor may count it anyway; the failed checks are logged
 * with the confirmation.
 *
 * Matched by label, so reports read by any earlier reader version are judged
 * the same way.
 */
export const BLOCKING_CHECKS = [
  "The report's totals were found",
  "Every line item was read",
  "Line numbers run 1 to the last with no gaps",
];

type Check = { label: string; ok: boolean; detail?: string };

export function failedChecks(checks: Check[] | null | undefined): { blocking: Check[]; overridable: Check[] } {
  const failed = (checks ?? []).filter((c) => !c.ok);
  return {
    blocking: failed.filter((c) => BLOCKING_CHECKS.includes(c.label)),
    overridable: failed.filter((c) => !BLOCKING_CHECKS.includes(c.label)),
  };
}
