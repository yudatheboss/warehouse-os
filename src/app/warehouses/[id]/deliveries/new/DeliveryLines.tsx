"use client";

import { useState } from "react";

type Product = { sku: string; name: string; piece_name: string | null; pack_size: number | null };
type Line = { key: number; sku: string; qty: string; pack: string; processed: boolean };

/**
 * The lines of a delivery: a product and a quantity, as many as needed, each
 * marked processed or not. A product counted by the piece (pods) is entered in
 * packs, with how many pieces are in each. Posted as parallel lists sku[],
 * qty[], pack_size[], processed[].
 */
const INPUT =
  "min-h-11 rounded-md border border-line bg-white px-3 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30";

export function DeliveryLines({ products }: { products: Product[] }) {
  const [lines, setLines] = useState<Line[]>([{ key: 0, sku: "", qty: "", pack: "", processed: false }]);
  // The picker fills in "SKU · name"; the SKU is everything before the dot.
  const productOf = (l: Line) => {
    const code = l.sku.split(" · ")[0].trim().toUpperCase();
    return products.find((p) => p.sku.toUpperCase() === code);
  };
  const [next, setNext] = useState(1);

  const update = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const add = () => {
    setLines((ls) => [...ls, { key: next, sku: "", qty: "", pack: "", processed: false }]);
    setNext((n) => n + 1);
  };
  const remove = (key: number) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : ls));

  const anyPieces = lines.some((l) => productOf(l)?.piece_name);
  const total = lines.reduce((t, l) => t + (Number(l.qty) > 0 ? Number(l.qty) : 0), 0);

  return (
    <div className="flex flex-col gap-3">
      <datalist id="product-options">
        {products.map((p) => (
          <option key={p.sku} value={`${p.sku} · ${p.name}`} />
        ))}
      </datalist>

      {lines.map((l, i) => {
        const p = productOf(l);
        const piece = p?.piece_name || "";
        const pack = l.pack || String(p?.pack_size ?? 1);
        const pieces = Number(l.qty) > 0 && Number(pack) > 0 ? Number(l.qty) * Number(pack) : 0;
        return (
          <div key={l.key} className="flex flex-col gap-3 rounded-md border border-line p-3 sm:flex-row sm:flex-wrap sm:items-end">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
              <span className="font-semibold">Product {lines.length > 1 ? i + 1 : ""}</span>
              <input
                name="sku"
                list="product-options"
                value={l.sku}
                onChange={(e) => update(l.key, { sku: e.target.value, pack: "" })}
                placeholder="Type a SKU or a name"
                autoComplete="off"
                className={INPUT}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm sm:w-28">
              <span className="font-semibold">{piece ? "Packs" : "Quantity"}</span>
              <input
                name="qty"
                type="number"
                inputMode="numeric"
                min={1}
                value={l.qty}
                onChange={(e) => update(l.key, { qty: e.target.value })}
                className={INPUT}
              />
            </label>
            {piece ? (
              <label className="flex flex-col gap-1 text-sm sm:w-32">
                <span className="font-semibold">{piece[0].toUpperCase() + piece.slice(1)}s per pack</span>
                <input
                  name="pack_size"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={pack}
                  onChange={(e) => update(l.key, { pack: e.target.value })}
                  className={INPUT}
                />
              </label>
            ) : (
              <input type="hidden" name="pack_size" value="" />
            )}
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={l.processed}
                onChange={(e) => update(l.key, { processed: e.target.checked })}
                className="size-5 accent-accent"
              />
              Processed
            </label>
            <input type="hidden" name="processed" value={l.processed ? "1" : "0"} />
            {lines.length > 1 && (
              <button
                type="button"
                onClick={() => remove(l.key)}
                className="min-h-11 text-sm font-semibold text-danger hover:underline"
              >
                Remove
              </button>
            )}
            {piece && pieces > 0 && (
              <p className="w-full text-sm text-muted">
                {pieces.toLocaleString()} {piece}s go into stock.
              </p>
            )}
          </div>
        );
      })}

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={add}
          className="min-h-11 rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-ground"
        >
          Add another product
        </button>
        {!anyPieces && <span className="text-sm text-muted">{total.toLocaleString()} units</span>}
      </div>
    </div>
  );
}
