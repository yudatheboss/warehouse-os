/* A warehouse is its number and its address. Written down once, used by every
   screen that shows one. */

export type Address = { street: string; suite: string; city: string; state: string; zip: string };

export type Warehouse = Address & { id: number; number: number; archived_at: Date | null };

export const ADDRESS_FIELDS = ["street", "suite", "city", "state", "zip"] as const;

export function warehouseLabel(w: { number: number }): string {
  return `Warehouse ${w.number}`;
}

/** "123 Main St, Suite 4, Springfield, IL 62701". Empty parts are left out. */
export function formatAddress(a: Address): string {
  const cityLine = [a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [a.street, a.suite, cityLine].filter(Boolean).join(", ");
}

export function readAddress(form: FormData): Address {
  const get = (k: string) => String(form.get(k) ?? "").trim();
  return { street: get("street"), suite: get("suite"), city: get("city"), state: get("state").toUpperCase(), zip: get("zip") };
}

/** The message for an incomplete address, or null when it is complete. */
export function missingAddress(a: Address): string | null {
  if (!a.street || !a.city || !a.state || !a.zip) return "Fill in the street, city, state and ZIP.";
  return null;
}
