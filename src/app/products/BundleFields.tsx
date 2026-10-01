"use client";

import { useState } from "react";
import { Field } from "../ui";

/**
 * "Sold in bundles": off for a single item (a machine is 1). On, the product
 * keeps its stock in units (pods, shirts) and every delivery and every sale
 * says how many units its bundle holds.
 */
export function BundleFields({ unit, size }: { unit?: string; size?: string }) {
  const [on, setOn] = useState(Boolean(unit));
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line p-3 sm:col-span-2">
      <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-5 accent-accent" />
        Sold in bundles
      </label>
      {on ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="What one unit is called" name="piece_name" defaultValue={unit} placeholder="pod" required />
          <Field label="Usual bundle size" name="pack_size" type="number" defaultValue={size} placeholder="12" />
          <p className="text-sm text-muted sm:col-span-2">
            Stock is counted in units. Each delivery and each sale says how many units its bundle holds.
          </p>
        </div>
      ) : (
        <>
          <input type="hidden" name="piece_name" value="" />
          <input type="hidden" name="pack_size" value="" />
          <p className="text-sm text-muted">A single item. Each one sold is 1.</p>
        </>
      )}
    </div>
  );
}
