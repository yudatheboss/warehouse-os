"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db, logActivity } from "@/lib/db";

/**
 * Warehouses are added, edited and archived. There is deliberately no delete:
 * every movement, sale and wire will point at a warehouse, and a deleted one
 * would leave them pointing at nothing.
 */

type Warehouse = { id: number; name: string; location: string; archived_at: Date | null };

function isDuplicateName(e: unknown): boolean {
  return (e as { code?: string })?.code === "23505";
}

const DUPLICATE = "A warehouse with that name already exists.";

export async function addWarehouse(form: FormData): Promise<void> {
  const user = await requireUser();
  const name = String(form.get("name") ?? "").trim();
  const location = String(form.get("location") ?? "").trim();
  if (!name) redirect("/?error=" + encodeURIComponent("Give the warehouse a name."));

  const sql = await db();
  let id: number;
  try {
    id = await sql.begin(async (tx) => {
      const [row] = await tx<Warehouse[]>`
        INSERT INTO warehouses (name, location, created_by)
        VALUES (${name}, ${location}, ${user.id})
        RETURNING id, name, location, archived_at
      `;
      await logActivity(tx, { userId: user.id, entity: "warehouse", entityId: row.id, action: "created", after: row });
      return row.id;
    });
  } catch (e) {
    if (isDuplicateName(e)) redirect("/?error=" + encodeURIComponent(DUPLICATE));
    throw e;
  }
  revalidatePath("/");
  redirect(`/warehouses/${id}`);
}

export async function editWarehouse(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(form.get("id"));
  const name = String(form.get("name") ?? "").trim();
  const location = String(form.get("location") ?? "").trim();
  const back = `/warehouses/${id}`;
  if (!name) redirect(back + "?error=" + encodeURIComponent("Give the warehouse a name."));

  const sql = await db();
  try {
    await sql.begin(async (tx) => {
      const [before] = await tx<Warehouse[]>`
        SELECT id, name, location, archived_at FROM warehouses WHERE id = ${id} FOR UPDATE
      `;
      if (!before) return;
      if (before.name === name && before.location === location) return;
      const [after] = await tx<Warehouse[]>`
        UPDATE warehouses SET name = ${name}, location = ${location}
        WHERE id = ${id}
        RETURNING id, name, location, archived_at
      `;
      await logActivity(tx, { userId: user.id, entity: "warehouse", entityId: id, action: "edited", before, after });
    });
  } catch (e) {
    if (isDuplicateName(e)) redirect(back + "?error=" + encodeURIComponent(DUPLICATE));
    throw e;
  }
  revalidatePath("/");
  redirect(back + "?saved=1");
}

export async function setWarehouseArchived(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(form.get("id"));
  const archive = form.get("archive") === "1";
  const back = `/warehouses/${id}`;

  const sql = await db();
  try {
    await sql.begin(async (tx) => {
      const [before] = await tx<Warehouse[]>`
        SELECT id, name, location, archived_at FROM warehouses WHERE id = ${id} FOR UPDATE
      `;
      if (!before || Boolean(before.archived_at) === archive) return;
      const [after] = await tx<Warehouse[]>`
        UPDATE warehouses SET archived_at = ${archive ? tx`now()` : null}
        WHERE id = ${id}
        RETURNING id, name, location, archived_at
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
  } catch (e) {
    // Restoring can collide with an active warehouse that took the same name.
    if (isDuplicateName(e)) redirect(back + "?error=" + encodeURIComponent(DUPLICATE));
    throw e;
  }
  revalidatePath("/");
  redirect(back);
}
