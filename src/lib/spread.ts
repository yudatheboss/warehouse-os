/**
 * Spreading a multi-day statement across its days, for charts only.
 *
 * A weekly statement books every sale on its first day, so a chart by day
 * shows one tall bar and four empty ones. When a statement covers several
 * days (it has a period end after its date) and all its sales sit on its
 * first day, a chart splits its total evenly over the working days
 * (Monday to Friday) in that range, or over every day when the range has no
 * working day. Nothing is stored: sale lines keep their real date, and every
 * total, the balance and stock are untouched. Daily reports are never spread.
 */

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const time = (d: string) => new Date(`${d}T00:00:00Z`).getTime();

/** The days a statement from `start` to `end` is spread over, or just `start` when it is one day. */
export function spreadDays(start: string, end: string | null | undefined): string[] {
  if (!end || end <= start) return [start];
  const all: string[] = [];
  for (let t = time(start); t <= time(end) && all.length < 31; t += DAY) all.push(iso(t));
  const work = all.filter((d) => {
    const w = new Date(`${d}T00:00:00Z`).getUTCDay();
    return w !== 0 && w !== 6;
  });
  return work.length ? work : all;
}

/** Whole cents split as evenly as possible over n days, the odd cents on the first days. */
export function splitCents(cents: number, n: number): number[] {
  const base = Math.trunc(cents / n);
  const rest = cents - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < Math.abs(rest) ? Math.sign(rest) : 0));
}

/** "Sep 21 to 25" or "Aug 28 to Sep 1", for the label on a spread day. */
export function spanLabel(start: string, end: string): string {
  const fmt = (d: string, month: boolean) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...(month ? { month: "short" } : {}), day: "numeric" });
  return `${fmt(start, true)} to ${fmt(end, start.slice(0, 7) !== end.slice(0, 7))}`;
}
