"use client";

import { useState } from "react";
import { Field } from "../ui";

/**
 * "Sold in bundles": off for a single item (a machine is 1). On, the product
 * keeps its stock in units (pods, shirts) and every delivery and every sale
 * says how many units its bundle holds.
 */
export function BundleFields({ unit }: { unit?: string; size?: string }) {
  const [on, setOn] = useState(Boolean(unit));
  return (
    <div className="rounded-2xl border border-line sm:col-span-2">
      <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 px-4 py-3">
        <span className="min-w-0">
          <span className="block text-sm font-semibold">Sold in bundles</span>
          <span className="block text-xs text-muted">{on ? "Pods, shirts: counted by the unit." : "Off: a single item. Each one sold is 1."}</span>
        </span>
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="peer sr-only" />
        <span
          aria-hidden
          className="relative h-7 w-12 shrink-0 rounded-full bg-line transition-colors peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
        />
      </label>
      {on ? (
        <div className="grid gap-4 border-t border-line px-4 py-4">
          <Field label="What one unit is called" name="piece_name" defaultValue={unit} placeholder="pod" required />
          {/* The count lives on the line: each delivery and each sale says how many units its bundle holds. */}
          <input type="hidden" name="pack_size" value="" />
          <p className="text-xs text-muted">Each delivery and each sale says how many {unit || "unit"}s its bundle holds.</p>
        </div>
      ) : (
        <>
          <input type="hidden" name="piece_name" value="" />
          <input type="hidden" name="pack_size" value="" />
        </>
      )}
    </div>
  );
}
