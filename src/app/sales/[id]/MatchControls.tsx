"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ProductPicker, type PickerProduct } from "../../products/ProductPicker";
import { matchListing } from "../actions";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";

/**
 * Linking a listing name on a draft report, one row at a time. Each pick or
 * bundle size saves on its own and the page refreshes in place: no reload,
 * no jump back to the top of the list.
 */
export function MatchPicker({
  reportId,
  listingKey,
  products,
  value,
  suggestedIds,
  addHref,
}: {
  reportId: number;
  listingKey: string;
  products: PickerProduct[];
  value: number | null;
  suggestedIds: number[];
  addHref?: string;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <div className="flex flex-col gap-1">
      <ProductPicker
        name="product"
        products={products}
        value={value}
        suggestedIds={suggestedIds}
        invalid
        addHref={addHref}
        onPick={(p) =>
          start(async () => {
            setError("");
            const r = await matchListing(reportId, listingKey, p.id);
            if (!r.ok) setError(r.error);
            router.refresh();
          })
        }
      />
      {busy && <span className="text-xs text-muted">Saving…</span>}
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  );
}

/** How many units one sale of this listing holds. Starts empty on every report; nothing is carried over. */
export function BundleSize({
  reportId,
  listingKey,
  productId,
  value,
  unit,
  guess,
}: {
  reportId: number;
  listingKey: string;
  productId: number;
  value: number;
  unit: string;
  guess: number | null;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const [text, setText] = useState(value >= 1 ? String(value) : "");
  const missing = !(Number(text) >= 1);

  function save() {
    const n = Number(text);
    if (!Number.isInteger(n) || n < 1 || n === value) return;
    start(async () => {
      setError("");
      const r = await matchListing(reportId, listingKey, productId, n);
      if (!r.ok) setError(r.error);
      router.refresh();
    });
  }

  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      <span className={`font-semibold ${missing ? "text-danger" : ""}`}>{unit[0].toUpperCase() + unit.slice(1)}s per sale</span>
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        value={text}
        placeholder={guess ? String(guess) : ""}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            save();
          }
        }}
        className={cn("w-24", missing && "border-danger")}
      />
      {missing && !busy && <span className="text-xs text-danger">Required for this report</span>}
      {busy && <span className="text-xs text-muted">Saving…</span>}
      {error && <span className="text-xs text-danger">{error}</span>}
    </label>
  );
}
