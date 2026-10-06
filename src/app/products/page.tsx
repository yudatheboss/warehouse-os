import Link from "next/link";
import { pieces } from "@/lib/units";
import { dollars } from "@/lib/reports/money";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageTitle, ErrorNote, Button } from "../ui";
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
  const rows = await sql<Row[]>`
    SELECT p.id, p.sku, p.name, p.model_number, p.category, p.archived_at, p.piece_name, p.pack_size,
           coalesce((SELECT sum(m.qty) FROM movements m WHERE m.product_id = p.id), 0)::int AS on_hand,
           coalesce(s.qty, 0)::int AS sold, coalesce(s.gross, 0)::bigint AS sold_cents
    FROM products p
    LEFT JOIN (
      SELECT l.product_id, sum(l.qty) AS qty, sum(l.gross_cents) AS gross
      FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id
      WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.product_id IS NOT NULL
      GROUP BY l.product_id
    ) s ON s.product_id = p.id
    WHERE (${showArchived} OR archived_at IS NULL)
      AND (${term} = '' OR name ILIKE ${like} OR sku ILIKE ${like}
           OR model_number ILIKE ${like} OR upc ILIKE ${like} OR category ILIKE ${like})
    ORDER BY archived_at IS NOT NULL, coalesce(s.gross, 0) DESC, lower(name)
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

  return (
    <>
      <PageTitle sub="One code per product, whatever it is called on any channel.">Products</PageTitle>
      <ErrorNote message={error} />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <form className="flex flex-1 gap-2" action="/products">
          {showArchived && <input type="hidden" name="archived" value="1" />}
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={term}
            placeholder="Search name, SKU, model number, UPC"
            className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-white px-3 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
          />
          <Button tone="plain">Search</Button>
        </form>
        <Link
          href="/products/import"
          className="flex min-h-11 items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-ground"
        >
          Import a list
        </Link>
      </div>

      <p className="mb-3 text-sm text-muted">
        {rows.length} {rows.length === 1 ? "product" : "products"}
        {term ? ` matching "${term}"` : ""}
      </p>

      {rows.length === 0 ? (
        <p className="mb-8 rounded-lg border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">
          {term ? "Nothing matches that search." : "No products yet. Add one below or import a list."}
        </p>
      ) : (
        <div className="mb-8 flex flex-col gap-6">
          {ordered.map(([category, items]) => (
            <section key={category}>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">
                {category} · {items.length}
              </h2>
              <ul className="overflow-hidden rounded-lg border border-line bg-white">
                {items.map((p) => (
                  <li key={p.id} className="border-b border-line last:border-0">
                    <Link
                      href={`/products/${p.id}`}
                      className={`flex flex-col gap-0.5 px-4 py-3 hover:bg-ground sm:flex-row sm:items-center sm:gap-4 ${
                        p.archived_at ? "opacity-60" : ""
                      }`}
                    >
                      <span className="font-mono text-sm font-semibold sm:w-44 sm:shrink-0">{p.sku}</span>
                      <span className="min-w-0 flex-1 font-medium">{p.name}</span>
                      <span className="text-sm text-muted">
                        {p.sold ? `${p.sold.toLocaleString()} sold · ${dollars(Number(p.sold_cents))}` : "None sold"}
                        {p.archived_at ? " · Archived" : ""}
                      </span>
                      <span className="text-sm font-semibold tabular-nums sm:w-24 sm:text-right">
                        {p.on_hand ? `${p.piece_name ? pieces(p.on_hand, p) : p.on_hand.toLocaleString()} on hand` : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-1 text-base font-bold">Add a product</h2>
        <p className="mb-4 text-sm text-muted">Leave SKU blank and the app makes one from the name.</p>
        <form action={addProduct} className="flex flex-col gap-4">
          <ProductFields skuHint="Made from the name" />
          <div>
            <Button>Add product</Button>
          </div>
        </form>
      </section>

      <p className="mt-6 text-sm">
        <Link
          href={showArchived ? "/products" : "/products?archived=1"}
          className="font-semibold text-accent hover:underline"
        >
          {showArchived ? "Hide archived products" : "Show archived products"}
        </Link>
      </p>
    </>
  );
}
