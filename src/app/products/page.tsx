import Link from "next/link";
import { pieces } from "@/lib/units";
import { dollars } from "@/lib/reports/money";
import { canEdit, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ErrorNote, Button } from "../ui";
import { ProductFields } from "./ProductFields";
import { AddProductSheet } from "./AddProductSheet";
import { parties } from "@/lib/companies";
import { safeReturn } from "./return-to";

type Row = {
  id: number;
  sku: string;
  name: string;
  model_number: string;
  category: string;
  archived_at: Date | null;
  on_hand: number;
  piece_name: string | null;
  pack_size: number | null;
  sold: number; // units sold on counted reports (sales, not pieces)
  sold_cents: number;
  models: string | null; // a master: the models under it, by SKU
};

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; c?: string; error?: string; archived?: string; add?: string; return_to?: string }>;
}) {
  const me = await requireUser();
  const { q = "", c, error, archived, add, return_to } = await searchParams;
  const returnTo = safeReturn(return_to);
  const showArchived = archived === "1";
  const term = q.trim();
  const like = `%${term}%`;

  const sql = await db();
  // One row per master (models fold into it) and per product that has no master.
  // Stock and sales are counted across the master and every model under it.
  const rows = await sql<Row[]>`
    SELECT p.id, p.sku, p.name, p.model_number, p.category, p.archived_at, p.piece_name, p.pack_size,
           coalesce((SELECT sum(m.qty) FROM movements m JOIN products x ON x.id = m.product_id
                     WHERE coalesce(x.master_id, x.id) = p.id), 0)::int AS on_hand,
           coalesce(s.qty, 0)::int AS sold, coalesce(s.gross, 0)::bigint AS sold_cents,
           (SELECT string_agg(c.sku, ', ' ORDER BY c.sku) FROM products c WHERE c.master_id = p.id) AS models
    FROM products p
    LEFT JOIN (
      SELECT coalesce(x.master_id, x.id) AS root_id, sum(l.qty) AS qty, sum(l.gross_cents) AS gross
      FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id JOIN products x ON x.id = l.product_id
      WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0
      GROUP BY 1
    ) s ON s.root_id = p.id
    WHERE p.master_id IS NULL AND (${showArchived} OR p.archived_at IS NULL)
      AND (${term} = '' OR p.name ILIKE ${like} OR p.sku ILIKE ${like} OR p.model_number ILIKE ${like}
           OR p.upc ILIKE ${like} OR p.category ILIKE ${like}
           OR EXISTS (SELECT 1 FROM products c WHERE c.master_id = p.id
                      AND (c.name ILIKE ${like} OR c.sku ILIKE ${like} OR c.model_number ILIKE ${like})))
    ORDER BY p.archived_at IS NOT NULL, coalesce(s.gross, 0) DESC, lower(p.name)
  `;

  const { supplier: supplierCo } = await parties(sql, me.company_id);
  const supplierName = supplierCo?.name ?? "";
  const masters = await sql<{ id: number; sku: string; name: string }[]>`
    SELECT id, sku, name FROM products WHERE master_id IS NULL AND archived_at IS NULL ORDER BY lower(name)
  `;

  // Best sellers first: categories by what they sold in total, products
  // within a category by what each sold. Nothing sold sinks to the bottom.
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = r.category || "No category";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const total = (xs: Row[]) => xs.reduce((t, x) => t + Number(x.sold_cents), 0);
  const ordered = [...groups.entries()].sort(([, a], [, b]) => total(b) - total(a));

  // A category is opened by name; a search shows every match at once.
  const category = c ?? null;
  const list = term ? rows : category !== null ? (groups.get(category) ?? []) : [];
  const unitsOf = (xs: Row[]) => xs.filter((x) => !x.piece_name).reduce((t, x) => t + x.on_hand, 0);
  const keep = (extra: string) => `/products?${showArchived ? "archived=1&" : ""}${extra}`;

  return (
    <>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div className="min-w-0">
          {category !== null && !term ? (
            <>
              <Link href={keep("")} className="mb-1 inline-block text-sm text-muted hover:text-ink">
                ← All products
              </Link>
              <h1 className="truncate text-2xl font-bold tracking-tight sm:text-3xl">{category}</h1>
              <p className="mt-1 text-sm text-muted">
                {list.length} {list.length === 1 ? "product" : "products"} · {dollars(total(list))} sold
              </p>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Products</h1>
              <p className="mt-1 text-sm text-muted">
                {rows.length} products in {groups.size} {groups.size === 1 ? "category" : "categories"}
              </p>
            </>
          )}
        </div>
        {canEdit(me) && (
          <AddProductSheet startOpen={add === "1"} returnTo={returnTo}>
            <ProductFields masters={masters} values={category ? { category } : undefined} supplier={supplierName} />
          </AddProductSheet>
        )}
      </div>
      <ErrorNote message={error} />

      <form className="mb-6 flex gap-2" action="/products">
        {showArchived && <input type="hidden" name="archived" value="1" />}
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={term}
          placeholder="Search name, SKU, model, UPC"
          className="min-h-11 min-w-0 flex-1 rounded-full border border-line bg-white px-4 text-base outline-none focus:border-ink"
        />
        <Button tone="plain">Search</Button>
      </form>

      {rows.length === 0 ? (
        <p className="card mb-8 px-4 py-10 text-center text-sm text-muted">
          {term ? "Nothing matches that search." : "No products yet. Tap Add product to add the first one."}
        </p>
      ) : term || category !== null ? (
        list.length === 0 ? (
          <p className="card mb-8 px-4 py-10 text-center text-sm text-muted">Nothing in this category.</p>
        ) : (
          <ul className="card mb-8 overflow-hidden">
            {list.map((p) => (
              <li key={p.id} className="border-b border-line last:border-0">
                <Link
                  href={`/products/${p.id}`}
                  className={`flex items-center justify-between gap-3 px-4 py-3 hover:bg-ground/60 ${p.archived_at ? "opacity-60" : ""}`}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium leading-snug">{p.name}</span>
                    <span className="block text-xs text-muted">
                      {p.sku}
                      {p.models ? ` · models ${p.models}` : ""}
                      {p.on_hand ? ` · ${p.piece_name ? pieces(p.on_hand, p) : p.on_hand.toLocaleString()} on hand` : ""}
                      {p.archived_at ? " · Archived" : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums">{p.sold ? dollars(Number(p.sold_cents)) : "None"}</span>
                    <span className="block text-xs text-muted">{p.sold ? `${p.sold.toLocaleString()} sold` : "sold"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : (
        <ul className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {ordered.map(([name, items]) => {
            const units = unitsOf(items);
            // Shaded like a market heatmap: the more a category sold, the deeper its green.
            // Square root, so the top seller does not wash every other card out to white.
            const sold = total(items);
            const top = total(ordered[0][1]);
            const depth = sold > 0 && top > 0 ? Math.round(12 + 88 * Math.sqrt(sold / top)) : 0;
            const dark = depth > 55;
            return (
              <li key={name}>
                <Link
                  href={keep(`c=${encodeURIComponent(name)}`)}
                  className={`press flex h-full flex-col justify-between rounded-2xl p-4 transition-[filter] hover:brightness-95 ${depth ? "" : "card"} ${dark ? "text-white" : ""}`}
                  style={depth ? { background: `color-mix(in srgb, var(--color-accent) ${depth}%, white)` } : undefined}
                >
                  <span>
                    <span className="block truncate text-base font-semibold">{name}</span>
                    <span className={`block text-xs ${dark ? "text-white/75" : "text-muted"}`}>
                      {items.length} {items.length === 1 ? "product" : "products"}
                      {units ? ` · ${units.toLocaleString()} on hand` : ""}
                    </span>
                  </span>
                  <span className="mt-4 block text-lg font-bold tabular-nums">{dollars(sold)}</span>
                  <span className={`block text-xs ${dark ? "text-white/75" : "text-muted"}`}>sold</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-6 flex justify-center gap-6 text-sm">
        {canEdit(me) && (
          <Link href="/products/import" className="text-muted hover:text-ink hover:underline">
            Import a list
          </Link>
        )}
        <Link href={showArchived ? "/products" : "/products?archived=1"} className="text-muted hover:text-ink hover:underline">
          {showArchived ? "Hide archived products" : "Show archived products"}
        </Link>
      </p>
    </>
  );
}
