"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireEditor } from "@/lib/auth";
import { db, logActivity } from "@/lib/db";
import { ADDRESS_FIELDS, missingAddress, readAddress, type Warehouse } from "@/lib/warehouse";

/**
 * A warehouse is numbered by the app (Warehouse 1, 2, 3, in order, no gaps) and
 * described by its address. It is added, edited and archived. There is
 * deliberately no delete: every movement, sale and wire will point at one.
 */

const COLS = "id, number, street, suite, city, state, zip, archived_at";

export async function addWarehouse(form: FormData): Promise<void> {
  const user = await requireEditor();
  const address = readAddress(form);
  const missing = missingAddress(address);
  if (missing) redirect("/warehouses/new?error=" + encodeURIComponent(missing));

  const sql = await db();
  const number = await sql.begin(async (tx) => {
    /* The next number is worked out inside the transaction, with the table
       locked against other adds, so two people adding at once cannot take the
       same number and a failed add leaves no gap. */
    await tx`LOCK TABLE warehouses IN SHARE ROW EXCLUSIVE MODE`;
    const [{ next }] = await tx<{ next: number }[]>`
      SELECT coalesce(max(number), 0) + 1 AS next FROM warehouses
    `;
    const [row] = await tx<Warehouse[]>`
      INSERT INTO warehouses (number, street, suite, city, state, zip, created_by)
      VALUES (${next}, ${address.street}, ${address.suite}, ${address.city}, ${address.state},
              ${address.zip}, ${user.id})
      RETURNING ${tx.unsafe(COLS)}
    `;
    await logActivity(tx, { userId: user.id, entity: "warehouse", entityId: row.id, action: "created", after: row });
    return row.number;
  });
  revalidatePath("/");
  // Pages are addressed by the warehouse number, never the internal id.
  redirect(`/warehouses/${number}`);
}

export async function editWarehouse(form: FormData): Promise<void> {
  const user = await requireEditor();
  const id = Number(form.get("id"));
  const address = readAddress(form);
  const back = `/warehouses/${Number(form.get("number"))}/edit`;
  const missing = missingAddress(address);
  if (missing) redirect(back + "?error=" + encodeURIComponent(missing));

  const sql = await db();
  await sql.begin(async (tx) => {
    const [before] = await tx<Warehouse[]>`
      SELECT ${tx.unsafe(COLS)} FROM warehouses WHERE id = ${id} FOR UPDATE
    `;
    if (!before) return;
    if (ADDRESS_FIELDS.every((f) => before[f] === address[f])) return;
    const [after] = await tx<Warehouse[]>`
      UPDATE warehouses SET street = ${address.street}, suite = ${address.suite}, city = ${address.city},
        state = ${address.state}, zip = ${address.zip}
      WHERE id = ${id}
      RETURNING ${tx.unsafe(COLS)}
    `;
    await logActivity(tx, { userId: user.id, entity: "warehouse", entityId: id, action: "edited", before, after });
  });
  revalidatePath("/");
  redirect(back + "?saved=1");
}

export async function setWarehouseArchived(form: FormData): Promise<void> {
  const user = await requireEditor();
  const id = Number(form.get("id"));
  const archive = form.get("archive") === "1";

  const sql = await db();
  await sql.begin(async (tx) => {
    const [before] = await tx<Warehouse[]>`
      SELECT ${tx.unsafe(COLS)} FROM warehouses WHERE id = ${id} FOR UPDATE
    `;
    if (!before || Boolean(before.archived_at) === archive) return;
    const [after] = await tx<Warehouse[]>`
      UPDATE warehouses SET archived_at = ${archive ? tx`now()` : null}
      WHERE id = ${id}
      RETURNING ${tx.unsafe(COLS)}
    `;
    await logActivity(tx, {
      userId: user.id,
      entity: "warehouse",
      entityId: id,
      action: archive ? "archived" : "restored",
      before,
      after,
    });
  });
  revalidatePath("/");
  redirect(`/warehouses/${Number(form.get("number"))}/edit`);
}
