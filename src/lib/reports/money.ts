/** "$1,378.00" -> 137800. Whole cents, never floating dollars. */
export function cents(s: string): number {
  const clean = s.replace(/[$,\s]/g, "");
  const neg = clean.startsWith("-") || clean.startsWith("(");
  const [whole, frac = ""] = clean.replace(/[-()]/g, "").split(".");
  const n = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  if (!Number.isFinite(n)) throw new Error(`Not an amount: ${s}`);
  return neg ? -n : n;
}

export function dollars(c: number): string {
  return (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** "9/15/2026" -> "2026-09-15". */
export function usDate(s: string): string | null {
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/** "Tue, Sep 15, 2026" -> "2026-09-15". */
export function longDate(s: string): string | null {
  const m = s.match(/([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})/);
  if (!m) return null;
  const mm = MONTHS[m[1].toLowerCase()];
  return mm ? `${m[3]}-${mm}-${m[2].padStart(2, "0")}` : null;
}
