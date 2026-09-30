import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageTitle, ErrorNote, Field, Button } from "./ui";
import { addWarehouse } from "./warehouses/actions";

type Row = { id: number; name: string; location: string; archived_at: Date | null };

export default async function WarehousesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; archived?: string }>;
}) {
  await requireUser();
  const { error, archived } = await searchParams;
  const showArchived = archived === "1";

  const sql = await db();
  const rows = await sql<Row[]>`
    SELECT id, name, location, archived_at FROM warehouses
    WHERE ${showArchived} OR archived_at IS NULL
    ORDER BY archived_at IS NOT NULL, id
  `;

  return (
    <>
      <PageTitle sub="Every place stock sits. Each one keeps its own stock and its own balance.">
        Warehouses
      </PageTitle>

      <ErrorNote message={error} />

      {rows.length === 0 ? (
        <p className="mb-8 rounded-lg border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">
          No warehouses yet. Add the first one below.
        </p>
      ) : (
        <ul className="mb-8 grid gap-3 sm:grid-cols-2">
          {rows.map((w) => (
            <li key={w.id}>
              <Link
                href={`/warehouses/${w.id}`}
                className={`flex min-h-24 flex-col justify-center gap-1 rounded-lg border bg-white px-5 py-4 hover:border-accent ${
                  w.archived_at ? "border-dashed border-line opacity-70" : "border-line"
                }`}
              >
                <span className="text-xs font-bold uppercase tracking-wider text-muted">Warehouse {w.id}</span>
                <span className="text-lg font-bold">{w.name}</span>
                {w.location && <span className="text-sm text-muted">{w.location}</span>}
                {w.archived_at && <span className="text-xs font-semibold text-muted">Archived</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-4 text-base font-bold">Add a warehouse</h2>
        <form action={addWarehouse} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Name" name="name" required placeholder="Springfield" />
          <Field label="Location" name="location" placeholder="Main St, near MCO" />
          <Button>Add</Button>
        </form>
      </section>

      <p className="mt-6 text-sm">
        <Link href={showArchived ? "/" : "/?archived=1"} className="font-semibold text-accent hover:underline">
          {showArchived ? "Hide archived warehouses" : "Show archived warehouses"}
        </Link>
      </p>
    </>
  );
}
