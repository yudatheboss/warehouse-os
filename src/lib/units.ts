/**
 * How a product is counted. Most are whole units (a machine is 1). A product
 * with a piece name (pods) keeps its stock in pieces, is received in packs, and
 * each sale takes a set number of pieces. Every number on screen goes through
 * here so a pod count always says it is pods.
 */

export type Counting = { piece_name: string | null; pack_size: number | null };

export function byPiece(p: Counting): boolean {
  return Boolean(p.piece_name);
}

function plural(word: string, n: number): string {
  if (Math.abs(n) === 1) return word;
  return /(s|x|ch|sh)$/i.test(word) ? word + "es" : word + "s";
}

/** "1,008 pods" or "12 units". */
export function pieces(n: number, p: Counting): string {
  return `${n.toLocaleString()} ${plural(p.piece_name || "unit", n)}`;
}

/** "84 packs of 12", "83 packs of 12 and 7 pods", or "" for whole-unit products. */
export function inPacks(n: number, p: Counting): string {
  const size = p.pack_size ?? 0;
  if (!byPiece(p) || size <= 1 || n <= 0) return "";
  const packs = Math.floor(n / size);
  const rest = n - packs * size;
  const head = `${packs.toLocaleString()} ${plural("pack", packs)} of ${size}`;
  return rest ? `${head} and ${pieces(rest, p)}` : head;
}
