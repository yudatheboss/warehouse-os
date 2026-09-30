import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatAddress, warehouseLabel, type Warehouse } from "@/lib/warehouse";
import { PageTitle, ErrorNote, Button } from "./ui";
import { AddressFields } from "./warehouses/AddressFields";
import { addWarehouse } from "./warehouses/actions";

export default async function WarehousesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; archived?: string }>;
}) {
  await requireUser();
  const { error, archived } = await searchParams;
  const showArchived = archived === "1";

  const sql = await db();
  const rows = await sql<Warehouse[]>`
    SELECT id, number, street, suite, city, state, zip, archived_at FROM warehouses
    WHERE ${showArchived} OR archived_at IS NULL
    ORDER BY archived_at IS NOT NULL, number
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
                href={`/warehouses/${w.number}`}
                className={`flex min-h-24 flex-col justify-center gap-1 rounded-lg border bg-white px-5 py-4 hover:border-accent ${
                  w.archived_at ? "border-dashed border-line opacity-70" : "border-line"
                }`}
              >
                <span className="text-lg font-bold">{warehouseLabel(w)}</span>
                <span className="text-sm text-muted">{formatAddress(w) || "No address yet"}</span>
                {w.archived_at && <span className="text-xs font-semibold text-muted">Archived</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-1 text-base font-bold">Add a warehouse</h2>
        <p className="mb-4 text-sm text-muted">It is numbered automatically.</p>
        <form action={addWarehouse} className="flex flex-col gap-4">
          <AddressFields />
          <div>
            <Button>Add warehouse</Button>
          </div>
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
