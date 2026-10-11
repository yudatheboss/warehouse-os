import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEditor } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageTitle, ErrorNote, Button, when } from "../../../ui";
import { ProductFields } from "../../ProductFields";
import { editProduct, setProductArchived } from "../../actions";

type Product = {
  master_id: number | null;
  id: number;
  sku: string;
  name: string;
  model_number: string;
  upc: string;
  category: string;
  supplier: string;
  notes: string;
  piece_name: string;
  pack_size: number | null;
  source: string;
  archived_at: Date | null;
};

type Snapshot = Partial<Record<string, string | number | null>>;
type Entry = { at: Date; action: string; who: string | null; before: Snapshot | null; after: Snapshot | null };

const LABELS: Record<string, string> = {
  sku: "SKU",
  name: "Name",
  model_number: "Model number",
  upc: "UPC",
  category: "Category",
  supplier: "Supplier",
  notes: "Notes",
  piece_name: "Unit name (sold in bundles)",
  pack_size: "Usual bundle size",
};

function describe(e: Entry): string {
  if (e.action === "created") return `Added as ${e.after?.sku}`;
  if (e.action === "imported") return `Imported from ${e.after?.source ?? "a list"} as ${e.after?.sku}`;
  if (e.action === "archived") return "Archived";
  if (e.action === "restored") return "Restored";
  const changed = Object.keys(LABELS).filter((k) => (e.before?.[k] ?? "") !== (e.after?.[k] ?? ""));
  return (
    changed
      .map((k) => `${LABELS[k]} changed from ${e.before?.[k] || "blank"} to ${e.after?.[k] || "blank"}`)
      .join(". ") || "Edited"
  );
}

export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  await requireEditor();
  const { id } = await params;
  const { error, saved } = await searchParams;
  const pid = Number(id);
  if (!Number.isInteger(pid)) notFound();

  const sql = await db();
  const masters = await sql<{ id: number; sku: string; name: string }[]>`
    SELECT id, sku, name FROM products WHERE master_id IS NULL AND archived_at IS NULL ORDER BY lower(name)
  `;
  const [p] = await sql<Product[]>`
    SELECT id, sku, name, model_number, upc, category, supplier, notes, coalesce(piece_name, '') AS piece_name, pack_size, source, archived_at, master_id
    FROM products WHERE id = ${pid}
  `;
  if (!p) notFound();

  const history = await sql<Entry[]>`
    SELECT a.at, a.action, u.name AS who, a.before, a.after
    FROM activity a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.entity = 'product' AND a.entity_id = ${pid}
    ORDER BY a.at DESC, a.id DESC
  `;

  return (
    <>
      <Link href={`/products/${p.id}`} className="mb-3 inline-block text-sm text-muted hover:text-ink">
        ← {p.sku}
      </Link>
      <PageTitle sub={p.archived_at ? "Archived. Its history is kept." : p.category || undefined}>
        <span className="font-mono">{p.sku}</span>
        <br />
        {p.name}
      </PageTitle>

      <ErrorNote message={error} />
      {saved && (
        <p className="mb-4 rounded-xl bg-accent-soft px-3 py-2 text-sm text-accent">Saved.</p>
      )}

      <section className="mb-6 card p-5">
        <h2 className="mb-4 text-base font-bold">Details</h2>
        <form action={editProduct} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={p.id} />
          <ProductFields
            values={{
              sku: p.sku,
              name: p.name,
              model_number: p.model_number,
              upc: p.upc,
              category: p.category,
              supplier: p.supplier,
              notes: p.notes,
              piece_name: p.piece_name,
              pack_size: p.pack_size ? String(p.pack_size) : "",
              master_id: p.master_id ? String(p.master_id) : "",
            }}
            masters={masters}
            selfId={p.id}
          />
          <div>
            <Button>Save</Button>
          </div>
        </form>
      </section>

      <section className="mb-6 card p-5">
        <h2 className="mb-1 text-base font-bold">{p.archived_at ? "Restore" : "Archive"}</h2>
        <p className="mb-4 text-sm text-muted">
          {p.archived_at
            ? "Bring this product back into the list."
            : "Archiving hides it from the list. Nothing is deleted, and you can restore it."}
        </p>
        <form action={setProductArchived}>
          <input type="hidden" name="id" value={p.id} />
          <input type="hidden" name="archive" value={p.archived_at ? "0" : "1"} />
          <Button tone={p.archived_at ? "plain" : "danger"}>
            {p.archived_at ? "Restore product" : "Archive product"}
          </Button>
        </form>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-base font-bold">Changes to this product</h2>
        <ol className="flex flex-col gap-3 text-sm">
          {history.map((e, i) => (
            <li key={i} className="flex flex-col border-b border-line pb-3 last:border-0 last:pb-0">
              <span className="font-medium">{describe(e)}</span>
              <span className="text-muted">
                {when(e.at)}
                {e.who ? ` · ${e.who}` : ""}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
