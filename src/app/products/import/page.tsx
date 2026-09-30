import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { PageTitle, ErrorNote, Button, Field } from "../../ui";
import { importProducts } from "../actions";

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; added?: string; skipped?: string }>;
}) {
  await requireUser();
  const { error, added, skipped } = await searchParams;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/products" className="font-semibold text-accent hover:underline">
          All products
        </Link>
      </p>
      <PageTitle sub="Paste rows from a spreadsheet, or upload a CSV. The first row names the columns.">
        Import products
      </PageTitle>

      <ErrorNote message={error} />
      {added !== undefined && (
        <div className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">
          <p className="font-semibold">
            Added {added} {added === "1" ? "product" : "products"}.
          </p>
          {skipped && (
            <>
              <p className="mt-2">Skipped:</p>
              <pre className="whitespace-pre-wrap font-sans">{skipped}</pre>
            </>
          )}
        </div>
      )}

      <section className="rounded-lg border border-line bg-white p-5">
        <form action={importProducts} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Paste here</span>
            <textarea
              id="text"
              name="text"
              rows={10}
              placeholder={"Name\tModel number\tCategory\nNespresso Vertuo Next (Chrome)\tENV120C\tVERTUO"}
              className="rounded-md border border-line bg-white p-3 font-mono text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Or upload a CSV</span>
            <input id="file" name="file" type="file" accept=".csv,.tsv,.txt,text/csv" className="text-sm" />
          </label>
          <Field label="Where is this list from?" name="source" placeholder="Supplier price list, Oct 2026" />
          <div>
            <Button>Import</Button>
          </div>
        </form>
      </section>

      <section className="mt-6 text-sm text-muted">
        <h2 className="mb-2 font-bold text-ink">Columns it understands</h2>
        <p>
          Name (required), SKU, Model number, UPC, Category, Supplier, Notes. Other columns are ignored. A blank
          SKU is made from the name. A row whose SKU or model number is already in the list is skipped, never
          merged.
        </p>
      </section>
    </>
  );
}
