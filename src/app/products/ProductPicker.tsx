"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type PickerProduct = {
  id: number;
  sku: string;
  name: string;
  model_number: string;
  category: string;
  piece_name: string | null;
  aliases?: string[]; // names the seller's reports used for it, searched too
};

/**
 * Finding a product by typing instead of scrolling. Tapping the field opens a
 * search (full screen on a phone); best guesses sit on top, typing narrows the
 * list by name, SKU, model number, category or a name used before, and a tap
 * picks. The value goes into a hidden input, so it works inside any form.
 *
 * `submitOnPick` sends the surrounding form as soon as a product is picked.
 * `valueKind` says whether the hidden input carries the product id or its SKU.
 */
export function ProductPicker({
  name,
  products,
  value,
  suggestedIds = [],
  submitOnPick = false,
  valueKind = "id",
  placeholder = "Pick the product",
  onPick,
  invalid = false,
}: {
  name: string;
  products: PickerProduct[];
  value?: number | null;
  suggestedIds?: number[];
  submitOnPick?: boolean;
  valueKind?: "id" | "sku";
  placeholder?: string;
  onPick?: (p: PickerProduct) => void;
  invalid?: boolean;
}) {
  const [chosen, setChosen] = useState<PickerProduct | null>(() => products.find((p) => p.id === value) ?? null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const hidden = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const submitNext = useRef(false);

  const results = useMemo(() => rank(products, query, suggestedIds), [products, query, suggestedIds]);

  // Send the form once the hidden input holds the new value.
  useEffect(() => {
    if (submitNext.current) {
      submitNext.current = false;
      hidden.current?.form?.requestSubmit();
    }
  }, [chosen]);

  // While open: focus the search, keep the page behind from scrolling.
  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [open]);

  function pick(p: PickerProduct) {
    submitNext.current = submitOnPick && p.id !== chosen?.id;
    setChosen(p);
    setOpen(false);
    setQuery("");
    onPick?.(p);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.flat.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const p = results.flat[active];
      if (p) pick(p);
    }
  }

  return (
    <>
      <input
        ref={hidden}
        type="hidden"
        name={name}
        value={chosen ? (valueKind === "sku" ? chosen.sku : String(chosen.id)) : ""}
      />
      <button
        type="button"
        onClick={() => {
          setActive(0);
          setOpen(true);
        }}
        className={`flex min-h-11 w-full min-w-0 items-center justify-between gap-3 rounded-xl border bg-white px-3 py-2 text-left hover:border-accent ${
          invalid && !chosen ? "border-danger" : "border-line"
        }`}
      >
        {chosen ? (
          <span className="min-w-0">
            <span className="block truncate font-semibold">{chosen.name}</span>
            <span className="block truncate text-xs text-muted">{detail(chosen)}</span>
          </span>
        ) : (
          <span className={invalid ? "font-semibold text-danger" : "text-muted"}>{placeholder}</span>
        )}
        <span aria-hidden className="shrink-0 text-muted">
          {chosen ? "Change" : "Search"}
        </span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-stretch justify-center bg-ink/40 sm:items-start sm:pt-[10vh]"
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pick a product"
            className="flex h-full w-full flex-col bg-white sm:h-auto sm:max-h-[75vh] sm:max-w-lg sm:rounded-lg sm:shadow-xl"
            onKeyDown={onKey}
          >
            <div className="flex items-center gap-2 border-b border-line p-3">
              <input
                ref={search}
                id="product-search"
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                placeholder="Search name, SKU or model"
                autoComplete="off"
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-line px-3 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="min-h-11 shrink-0 px-2 text-sm font-semibold text-accent"
              >
                Cancel
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {results.flat.length === 0 && (
                <p className="px-4 py-8 text-center text-sm text-muted">No product matches “{query}”.</p>
              )}
              {results.sections.map((s) => (
                <section key={s.title}>
                  <h3 className="sticky top-0 bg-ground px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    {s.title}
                  </h3>
                  <ul>
                    {s.items.map((p) => {
                      const i = results.flat.indexOf(p);
                      return (
                        <li key={`${s.title}-${p.id}`}>
                          <button
                            type="button"
                            onClick={() => pick(p)}
                            onMouseEnter={() => setActive(i)}
                            className={`block w-full border-b border-line px-4 py-2.5 text-left ${
                              i === active ? "bg-accent-soft" : ""
                            } ${p.id === chosen?.id ? "font-bold" : ""}`}
                          >
                            <span className="block font-semibold">{p.name}</span>
                            <span className="block text-xs text-muted">{detail(p)}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function detail(p: PickerProduct): string {
  return [p.sku, p.category, p.piece_name ? `sold in bundles of ${p.piece_name}s` : ""].filter(Boolean).join(" · ");
}

function norm(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Empty search: best guesses first, then every product by category. A search:
 * every word typed must appear somewhere; a name or SKU that starts with the
 * search comes first.
 */
function rank(products: PickerProduct[], query: string, suggestedIds: number[]) {
  const q = norm(query);
  if (!q) {
    const best = suggestedIds.map((id) => products.find((p) => p.id === id)).filter((p): p is PickerProduct => !!p);
    const byCat = new Map<string, PickerProduct[]>();
    for (const p of [...products].sort((a, b) => a.name.localeCompare(b.name))) {
      const c = p.category.trim() || "Other";
      byCat.set(c, [...(byCat.get(c) ?? []), p]);
    }
    const sections = [
      ...(best.length ? [{ title: "Best match", items: best }] : []),
      ...[...byCat.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([title, items]) => ({ title, items })),
    ];
    return { sections, flat: sections.flatMap((s) => s.items) };
  }
  const words = q.split(" ");
  const scored = products
    .map((p) => {
      const name = norm(p.name);
      const sku = norm(p.sku);
      const hay = [name, sku, norm(p.model_number), norm(p.category), ...(p.aliases ?? []).map(norm)].join(" ");
      if (!words.every((w) => hay.includes(w))) return null;
      const score =
        (sku.startsWith(q) ? 4 : 0) + (name.startsWith(q) ? 3 : 0) + (name.includes(q) ? 2 : 0) +
        (suggestedIds.includes(p.id) ? 1 : 0);
      return { p, score };
    })
    .filter((x): x is { p: PickerProduct; score: number } => !!x)
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name))
    .map((x) => x.p);
  const sections = scored.length ? [{ title: `${scored.length} found`, items: scored }] : [];
  return { sections, flat: scored };
}
