import Link from "next/link";
import { pieces } from "@/lib/units";
import { dollars } from "@/lib/reports/money";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ErrorNote, Button } from "../ui";
import { ProductFields } from "./ProductFields";
import { addProduct } from "./actions";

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
  searchParams: Promise<{ q?: string; error?: string; archived?: string }>;
}) {
  await requireUser();
  const { q = "", error, archived } = await searchParams;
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

  const top = term || showArchived ? [] : rows.filter((r) => r.sold_cents > 0).slice(0, 5);
  const maxTop = Math.max(1, ...top.map((r) => Number(r.sold_cents)));

  return (
    <>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Products</h1>
          <p className="mt-1 text-sm text-muted">{rows.length} products, best sellers first.</p>
        </div>
        <a href="#add" className="press flex min-h-11 shrink-0 items-center rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink/85">
          Add product
        </a>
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

      {top.length > 0 && (
        <section className="card mb-8 p-5">
          <h2 className="mb-4 text-sm font-medium text-muted">Top sellers</h2>
          <ol className="flex flex-col gap-3">
            {top.map((p, i) => (
              <li key={p.id}>
                <Link href={`/products/${p.id}`} className="group block">
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium group-hover:underline">
                      <span className="mr-2 text-muted">{i + 1}</span>
                      {p.name}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{dollars(Number(p.sold_cents))}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-ground">
                    <div
                      className="animate-grow h-full rounded-full bg-accent"
                      style={{ width: `${(Number(p.sold_cents) / maxTop) * 100}%`, animationDelay: `${i * 60}ms` }}
                    />
                  </div>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      {rows.length === 0 ? (
        <p className="card mb-8 px-4 py-10 text-center text-sm text-muted">
          {term ? "Nothing matches that search." : "No products yet. Add one below or import a list."}
        </p>
      ) : (
        <div className="mb-8 flex flex-col gap-6">
          {ordered.map(([category, items]) => (
            <section key={category}>
              <h2 className="mb-2 flex items-baseline justify-between text-sm font-semibold">
                {category}
                <span className="font-normal text-muted">{dollars(total(items))}</span>
              </h2>
              <ul className="card overflow-hidden">
                {items.map((p) => (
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
                        <span className="block text-sm font-semibold tabular-nums">{p.sold ? dollars(Number(p.sold_cents)) : "—"}</span>
                        <span className="block text-xs text-muted">{p.sold ? `${p.sold.toLocaleString()} sold` : "none sold"}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <section id="add" className="card p-5">
        <h2 className="mb-1 text-base font-semibold">Add a product</h2>
        <p className="mb-4 text-sm text-muted">Every product needs its own SKU. A product that already exists is refused.</p>
        <form action={addProduct} className="flex flex-col gap-4">
          <ProductFields masters={masters} />
          <div>
            <Button>Add product</Button>
          </div>
        </form>
      </section>

      <p className="mt-6 flex justify-center gap-6 text-sm">
        <Link href="/products/import" className="text-muted hover:text-ink hover:underline">
          Import a list
        </Link>
        <Link href={showArchived ? "/products" : "/products?archived=1"} className="text-muted hover:text-ink hover:underline">
          {showArchived ? "Hide archived products" : "Show archived products"}
        </Link>
      </p>
    </>
  );
}
