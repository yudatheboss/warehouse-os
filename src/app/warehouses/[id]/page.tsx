import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageTitle, ErrorNote, Field, Button, when } from "../../ui";
import { editWarehouse, setWarehouseArchived } from "../actions";

type Warehouse = { id: number; name: string; location: string; created_at: Date; archived_at: Date | null };
type Entry = {
  at: Date;
  action: string;
  who: string | null;
  before: { name?: string; location?: string } | null;
  after: { name?: string; location?: string } | null;
};

function describe(e: Entry): string {
  if (e.action === "created") return `Added as ${e.after?.name ?? ""}`;
  if (e.action === "archived") return "Archived";
  if (e.action === "restored") return "Restored";
  const parts: string[] = [];
  if (e.before?.name !== e.after?.name) parts.push(`Renamed from ${e.before?.name} to ${e.after?.name}`);
  if (e.before?.location !== e.after?.location)
    parts.push(`Location changed to ${e.after?.location || "blank"}`);
  return parts.join(". ") || "Edited";
}

export default async function WarehousePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const { error, saved } = await searchParams;
  const wid = Number(id);
  if (!Number.isInteger(wid)) notFound();

  const sql = await db();
  const [w] = await sql<Warehouse[]>`
    SELECT id, name, location, created_at, archived_at FROM warehouses WHERE id = ${wid}
  `;
  if (!w) notFound();

  const history = await sql<Entry[]>`
    SELECT a.at, a.action, u.name AS who, a.before, a.after
    FROM activity a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.entity = 'warehouse' AND a.entity_id = ${wid}
    ORDER BY a.at DESC, a.id DESC
  `;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/" className="font-semibold text-accent hover:underline">
          All warehouses
        </Link>
      </p>
      <PageTitle sub={w.archived_at ? "Archived. Its history is kept." : w.location || undefined}>
        Warehouse {w.id}: {w.name}
      </PageTitle>

      <ErrorNote message={error} />
      {saved && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">Saved.</p>
      )}

      <section className="mb-6 rounded-lg border border-line bg-white p-5">
        <h2 className="mb-4 text-base font-bold">Details</h2>
        <form action={editWarehouse} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <input type="hidden" name="id" value={w.id} />
          <Field label="Name" name="name" required defaultValue={w.name} />
          <Field label="Location" name="location" defaultValue={w.location} />
          <Button>Save</Button>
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
