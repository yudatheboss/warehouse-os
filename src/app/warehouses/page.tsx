import Link from "next/link";
import { canEdit, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatAddress, warehouseLabel, type Warehouse } from "@/lib/warehouse";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { CountUp, ErrorNote } from "../ui";
import { WarehouseArt } from "./WarehouseArt";

type Card = Warehouse & { ready: number; waiting: number };

/**
 * Every warehouse as a big card: a drawing, the address, and three numbers.
 * Units of products sold in bundles (pods, shirts) are not added to machines.
 * Archived warehouses stay out of the way, one link at the bottom.
 */
export default async function WarehousesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; archived?: string }>;
}) {
  const edit = canEdit(await requireUser());
  const { error, archived } = await searchParams;
  const showArchived = archived === "1";

  const sql = await db();
  const rows = await sql<Card[]>`
    SELECT w.id, w.number, w.street, w.suite, w.city, w.state, w.zip, w.archived_at,
           coalesce(sum(m.qty) FILTER (WHERE m.state = 'processed' AND p.piece_name IS NULL), 0)::int AS ready,
           coalesce(sum(m.qty) FILTER (WHERE m.state = 'unprocessed' AND p.piece_name IS NULL), 0)::int AS waiting
    FROM warehouses w
    LEFT JOIN movements m ON m.warehouse_id = w.id
    LEFT JOIN products p ON p.id = m.product_id
    WHERE ${showArchived} = (w.archived_at IS NOT NULL)
    GROUP BY w.id
    ORDER BY w.number
  `;

  return (
    <>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{showArchived ? "Archived warehouses" : "Warehouses"}</h1>
          <p className="mt-1 text-sm text-muted">{showArchived ? "Kept for the record." : "Every place stock sits."}</p>
        </div>
        {edit && !showArchived && (
          <Link
            href="/warehouses/new"
            className={cn(buttonVariants(), "shrink-0")}
          >
            Add warehouse
          </Link>
        )}
      </div>

      <ErrorNote message={error} />

      {rows.length === 0 ? (
        <p className="card px-4 py-10 text-center text-sm text-muted">
          {showArchived ? "No archived warehouses." : "No warehouses yet. Tap Add warehouse to add the first one."}
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {rows.map((w) => (
            <li key={w.id}>
              <Link href={`/warehouses/${w.number}`} className="press card block overflow-hidden hover:border-ink/20">
                <WarehouseArt number={w.number} className="h-28 w-full" />
                <div className="px-5 pb-5 pt-4">
                  <div className="text-lg font-semibold">{warehouseLabel(w)}</div>
                  <div className="text-sm text-muted">{formatAddress(w) || "No address yet"}</div>
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {(
                      [
                        ["In stock", w.ready + w.waiting],
                        ["Ready", w.ready],
                        ["Waiting", w.waiting],
                      ] as const
                    ).map(([label, n]) => (
                      <div key={label} className="rounded-xl bg-ground px-3 py-2">
                        <div className="text-xs text-muted">{label}</div>
                        <div className={`text-lg font-semibold ${n < 0 ? "text-danger" : ""}`}>
                          <CountUp text={n.toLocaleString()} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-8 text-center text-sm">
        <Link href={showArchived ? "/warehouses" : "/warehouses?archived=1"} className="text-muted hover:text-ink hover:underline">
          {showArchived ? "Back to warehouses" : "Archived warehouses"}
        </Link>
      </p>
    </>
  );
}
