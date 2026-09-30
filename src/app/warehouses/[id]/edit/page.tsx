import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatAddress, warehouseLabel, type Address, type Warehouse } from "@/lib/warehouse";
import { PageTitle, ErrorNote, Button, when } from "../../../ui";
import { AddressFields } from "../../AddressFields";
import { editWarehouse, setWarehouseArchived } from "../../actions";

/* Before migration 4 a warehouse had a typed name and a location. History rows
   from then still carry those, so both shapes are read here. */
type Snapshot = Partial<Address> & { name?: string; location?: string; number?: number };
type Entry = { at: Date; action: string; who: string | null; before: Snapshot | null; after: Snapshot | null };

function addressOf(s: Snapshot | null): string {
  if (!s) return "";
  const a = { street: s.street ?? "", suite: s.suite ?? "", city: s.city ?? "", state: s.state ?? "", zip: s.zip ?? "" };
  return formatAddress(a) || s.location || "";
}

function describe(e: Entry): string {
  if (e.action === "archived") return "Archived";
  if (e.action === "restored") return "Restored";
  if (e.action === "created") {
    if (e.after?.name) return `Added as ${e.after.name}`;
    return `Added at ${addressOf(e.after)}`;
  }
  const parts: string[] = [];
  if (e.before?.name !== undefined && e.before.name !== e.after?.name) {
    parts.push(`Renamed from ${e.before.name} to ${e.after?.name}`);
  }
  const from = addressOf(e.before);
  const to = addressOf(e.after);
  if (from !== to) parts.push(`Address changed to ${to || "blank"}`);
  return parts.join(". ") || "Edited";
}

export default async function EditWarehousePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const { error, saved } = await searchParams;
  // The URL carries the warehouse number (/warehouses/3), not the internal id.
  const num = Number(id);
  if (!Number.isInteger(num)) notFound();

  const sql = await db();
  const [w] = await sql<Warehouse[]>`
    SELECT id, number, street, suite, city, state, zip, archived_at FROM warehouses WHERE number = ${num}
  `;
  if (!w) notFound();

  const history = await sql<Entry[]>`
    SELECT a.at, a.action, u.name AS who, a.before, a.after
    FROM activity a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.entity = 'warehouse' AND a.entity_id = ${w.id}
    ORDER BY a.at DESC, a.id DESC
  `;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/warehouses/${w.number}`} className="font-semibold text-accent hover:underline">
          Back to {warehouseLabel(w)}
        </Link>
      </p>
      <PageTitle sub={w.archived_at ? "Archived. Its history is kept." : formatAddress(w) || "No address yet"}>
        Edit {warehouseLabel(w)}
      </PageTitle>

      <ErrorNote message={error} />
      {saved && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">Saved.</p>
      )}

      <section className="mb-6 rounded-lg border border-line bg-white p-5">
        <h2 className="mb-4 text-base font-bold">Address</h2>
        <form action={editWarehouse} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={w.id} />
          <input type="hidden" name="number" value={w.number} />
          <AddressFields values={w} />
          <div>
            <Button>Save</Button>
          </div>
        </form>
      </section>

      <section className="mb-6 rounded-lg border border-line bg-white p-5">
        <h2 className="mb-1 text-base font-bold">{w.archived_at ? "Restore" : "Archive"}</h2>
        <p className="mb-4 text-sm text-muted">
          {w.archived_at
            ? "Bring this warehouse back into the list."
            : "Archiving hides it from the list. Nothing is deleted, and you can restore it."}
        </p>
        <form action={setWarehouseArchived}>
          <input type="hidden" name="id" value={w.id} />
          <input type="hidden" name="number" value={w.number} />
          <input type="hidden" name="archive" value={w.archived_at ? "0" : "1"} />
          <Button tone={w.archived_at ? "plain" : "danger"}>
            {w.archived_at ? "Restore warehouse" : "Archive warehouse"}
          </Button>
        </form>
      </section>

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-4 text-base font-bold">History</h2>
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
