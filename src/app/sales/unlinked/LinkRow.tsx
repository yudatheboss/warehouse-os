"use client";

import { useState } from "react";
import { ProductPicker, type PickerProduct } from "../../products/ProductPicker";

/**
 * Pick the product for one unlinked name. A bundle size box appears only when
 * the product is set up as a bundle (counted by the piece, like pods); every
 * other product takes one off stock per sale.
 */
export function LinkFields({ products, suggested }: { products: PickerProduct[]; suggested: number }) {
  const [picked, setPicked] = useState<PickerProduct | null>(null);
  return (
    <>
      <div className="min-w-0 flex-1">
        <ProductPicker name="product_id" products={products} placeholder="Pick the product or its master" onPick={setPicked} />
      </div>
      {picked?.piece_name && (
        <label className="flex shrink-0 items-center gap-2 text-sm">
          <input
            name="pieces_per_sale"
            inputMode="numeric"
            pattern="[0-9]*"
            required
            defaultValue={suggested}
            aria-label="Bundle size"
            className="min-h-11 w-16 rounded-xl border border-line bg-white px-2 text-center text-base"
          />
          <span className="text-muted">{picked.piece_name}s per sale</span>
        </label>
      )}
    </>
  );
}
