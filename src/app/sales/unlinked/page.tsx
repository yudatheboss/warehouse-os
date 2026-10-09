import Link from "next/link";
import { canEdit, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { dollars } from "@/lib/reports/money";
import { ErrorNote } from "../../ui";
import { type PickerProduct } from "../../products/ProductPicker";
import { LinkFields } from "./LinkRow";
import { linkListing } from "./actions";
import { parties } from "@/lib/companies";
import { possessive } from "@/lib/sales";

type Name = { key: string; name: string; qty: number; reports: number; gross: number; first: Date; last: Date };

/**
 * Every counted sale that is not linked to a product, one row per listing
 * name. Until a name is linked its units never come off stock, so this is the
 * list Needs attention points at. Linking a name links every sale under it.
 */
export default async function UnlinkedPage({ searchParams }: { searchParams: Promise<{ error?: string; linked?: string }> }) {
  const me = await requireUser();
  const { error, linked } = await searchParams;
  const sql = await db();
  const { seller } = await parties(sql, me.company_id);
  const listingOf = possessive(seller?.name ?? "Seller");
  const names = await sql<Name[]>`
    SELECT l.listing_key AS key, (array_agg(l.listing_name ORDER BY length(l.listing_name) DESC))[1] AS name,
           sum(l.qty)::int AS qty, count(DISTINCT l.report_id)::int AS reports, sum(l.gross_cents)::bigint AS gross,
           min(r.report_date) AS first, max(r.report_date) AS last
    FROM sale_lines l JOIN sales_reports r ON r.id = l.report_id
    WHERE r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0 AND l.product_id IS NULL
    GROUP BY l.listing_key
    ORDER BY sum(l.qty) DESC
  `;
  const products = await sql<PickerProduct[]>`
    SELECT p.id, p.sku, p.name, p.model_number, p.category, p.piece_name,
           coalesce((SELECT array_agg(n.example) FROM listing_names n WHERE n.product_id = p.id), '{}') AS aliases, (SELECT m.sku FROM products m WHERE m.id = p.master_id) AS master_sku, EXISTS (SELECT 1 FROM products c WHERE c.master_id = p.id) AS has_models,
           -- What is left of it across every warehouse, its master's family counted together.
           (SELECT coalesce(sum(m.qty), 0) FROM movements m JOIN products x ON x.id = m.product_id
            WHERE m.state = 'processed' AND coalesce(x.master_id, x.id) = coalesce(p.master_id, p.id))::int AS on_hand
    FROM products p WHERE p.archived_at IS NULL ORDER BY lower(p.name)
  `;
  const units = names.reduce((t, n) => t + n.qty, 0);
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <>
      <Link href="/sales" className="mb-3 inline-block text-sm text-muted hover:text-ink">
        ← Sales
      </Link>
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Not linked</h1>
      <p className="mb-5 mt-1 text-sm text-muted">
        {names.length
          ? `${units.toLocaleString()} sold under ${names.length} ${names.length === 1 ? "name" : "names"} that no product claims yet. Until linked they never come off stock.`
          : "Every sale is linked to a product."}
      </p>
      <ErrorNote message={error} />
      {linked && <p className="mb-4 rounded-xl bg-accent-soft px-3 py-2 text-sm text-accent">Linked {Number(linked).toLocaleString()} sold.</p>}

      <ul className="flex flex-col gap-3">
        {names.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span>
              <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-amber-400 align-middle" />
              {listingOf} listing
            </span>
            <span>
              <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-accent align-middle" />
              Our product
            </span>
            {canEdit(me) && (
              <Link href={`/products?add=1&return_to=${encodeURIComponent("/sales/unlinked")}`} className="font-semibold text-ink underline">
                + New product
              </Link>
            )}
          </p>
        )}
        {names.map((n) => (
          <li key={n.key} className="card p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">{listingOf} listing</p>
                <p className="font-medium leading-snug text-amber-950">“{n.name}”</p>
                <p className="text-xs text-muted">
                  {n.reports} {n.reports === 1 ? "report" : "reports"} · {fmt.format(new Date(n.first))}
                  {n.last && fmt.format(new Date(n.last)) !== fmt.format(new Date(n.first)) ? ` to ${fmt.format(new Date(n.last))}` : ""}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold tabular-nums">{n.qty.toLocaleString()} sold</p>
                <p className="text-xs text-muted">{dollars(Number(n.gross))}</p>
              </div>
            </div>
            {canEdit(me) && (
              <form action={linkListing} className="flex flex-col gap-2 sm:flex-row">
                <input type="hidden" name="key" value={n.key} />
                <LinkFields products={products} suggested={bundleOf(n.name)} addHref={`/products?add=1&return_to=${encodeURIComponent("/sales/unlinked")}`} />
                <button className="press min-h-11 shrink-0 rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink/85">Link</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** A count the name states ("2-pack", "3 pack", "(2)"); otherwise 1. Only a starting value: the person checks it. */
function bundleOf(name: string): number {
  const m = /(\d+)\s*-?\s*(pack|pk|pcs|pieces|ct)\b/i.exec(name) ?? /\((\d+)\)/.exec(name);
  const n = m ? Number(m[1]) : 1;
  return n >= 1 && n <= 100 ? n : 1;
}
