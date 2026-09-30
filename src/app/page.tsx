import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatAddress, warehouseLabel, type Warehouse } from "@/lib/warehouse";
import { ErrorNote } from "./ui";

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
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Warehouses</h1>
          <p className="mt-1 text-sm text-muted">Every place stock sits.</p>
        </div>
        <Link
          href="/warehouses/new"
          className="flex min-h-11 shrink-0 items-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:bg-accent/90"
        >
          Add warehouse
        </Link>
      </div>

      <ErrorNote message={error} />

      {rows.length === 0 ? (
        <p className="mb-8 rounded-lg border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">
          No warehouses yet. Tap Add warehouse to add the first one.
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

      <p className="mt-6 text-sm">
        <Link href={showArchived ? "/" : "/?archived=1"} className="font-semibold text-accent hover:underline">
          {showArchived ? "Hide archived warehouses" : "Show archived warehouses"}
        </Link>
      </p>
    </>
  );
}
