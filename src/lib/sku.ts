import type { Tx } from "./db";

/**
 * Master SKU codes: BRAND-MODEL-NNN, for example NES-VERTUO-001.
 *
 * BRAND is the first three letters of the name's first word, MODEL is up to six
 * letters of the next meaningful word, NNN counts up within that prefix. The
 * code is only a suggestion made once, at creation. It can be edited, and
 * nothing in the app depends on how it was built: everything points at the
 * product's id.
 */

const SKIP = new Set(["of", "the", "and", "with", "for", "a", "an", "de"]);

function letters(word: string): string {
  return word.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function skuPrefix(name: string): string {
  const words = name
    .replace(/\(.*?\)/g, " ") // colour and variant notes in brackets are not the model
    .split(/\s+/)
    .map(letters)
    .filter(Boolean);
  const brand = (words[0] ?? "ITEM").slice(0, 3).padEnd(3, "X");
  const model = words.slice(1).find((w) => !SKIP.has(w.toLowerCase()));
  return model ? `${brand}-${model.slice(0, 6)}` : brand;
}

/** The next free code for this name. Call inside the transaction that inserts. */
export async function nextSku(tx: Tx, name: string): Promise<string> {
  const prefix = skuPrefix(name);
  // Serialise code allocation for this prefix until the transaction ends.
  await tx`SELECT pg_advisory_xact_lock(hashtext(${"sku:" + prefix}))`;
  const rows = await tx<{ sku: string }[]>`
    SELECT sku FROM products WHERE sku ~ ${"^" + prefix.replace(/[-]/g, "\\-") + "-[0-9]+$"}
  `;
  let max = 0;
  for (const r of rows) {
    const n = Number(r.sku.slice(prefix.length + 1));
    if (n > max) max = n;
  }
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}
