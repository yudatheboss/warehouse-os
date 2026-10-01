/**
 * Single items and bundled products. Most products are single items: a coffee
 * machine is 1. A product sold in bundles (pods, shirts) keeps its stock in
 * units (pods), is supplied in bundles of any size, and each sale is one bundle
 * of a size set on the listing. Units of a bundled product are never added to
 * other products' units. Every number on screen goes through here so a pod
 * count always says it is pods.
 *
 * Stored as products.piece_name (the unit's name; set means "sold in bundles")
 * and products.pack_size (the usual bundle size, only a starting number).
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

/** A bundle's name: "10-pack". */
export function bundle(size: number): string {
  return `${size}-pack`;
}

/** "7 × 10-pack". */
export function bundles(count: number, size: number): string {
  return `${count.toLocaleString()} × ${bundle(size)}`;
}

/** Units left, read as bundles of the usual size: "about 84 × 12-pack + 2 pods". "" for single items. */
export function inPacks(n: number, p: Counting): string {
  const size = p.pack_size ?? 0;
  if (!byPiece(p) || size <= 1 || n <= 0) return "";
  const packs = Math.floor(n / size);
  const rest = n - packs * size;
  return rest ? `about ${bundles(packs, size)} + ${pieces(rest, p)}` : bundles(packs, size);
}
