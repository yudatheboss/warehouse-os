"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { db, logActivity } from "@/lib/db";
import { hashInboxKey, newInboxKey } from "@/lib/inbox";
import { siteUrl } from "@/lib/password-links";

/** Make a key that sends reports into this warehouse. The key is returned once and never shown again. */
export async function makeInboxKey(
  warehouseNumber: number,
  name: string,
): Promise<{ ok: true; key: string; url: string } | { ok: false; error: string }> {
  const me = await requireAdmin();
  const sql = await db();
  const [w] = await sql<{ id: number; archived_at: Date | null }[]>`SELECT id, archived_at FROM warehouses WHERE number = ${warehouseNumber}`;
  if (!w) return { ok: false, error: "That warehouse does not exist." };
  if (w.archived_at) return { ok: false, error: "That warehouse is archived." };
  const key = newInboxKey();
  const label = name.trim().slice(0, 80) || "Seller's software";
  await sql.begin(async (tx) => {
    const [k] = await tx<{ id: number }[]>`
      INSERT INTO inbox_keys (warehouse_id, name, key_hash, created_by) VALUES (${w.id}, ${label}, ${hashInboxKey(key)}, ${me.id}) RETURNING id
    `;
    await logActivity(tx, { userId: me.id, entity: "inbox_key", entityId: k.id, action: "created", after: { warehouse: warehouseNumber, name: label } });
  });
  revalidatePath(`/warehouses/${warehouseNumber}`);
  return { ok: true, key, url: `${await siteUrl()}/api/reports/inbox` };
}

/** Turn a key off. Kept for the record; reports it sent stay. */
export async function turnOffInboxKey(form: FormData): Promise<void> {
  const me = await requireAdmin();
  const id = Number(form.get("id"));
  const number = Number(form.get("warehouse"));
  if (!Number.isInteger(id)) return;
  const sql = await db();
  await sql.begin(async (tx) => {
    const done = await tx`UPDATE inbox_keys SET revoked_at = now() WHERE id = ${id} AND revoked_at IS NULL RETURNING id`;
    if (done.length) await logActivity(tx, { userId: me.id, entity: "inbox_key", entityId: id, action: "turned off" });
  });
  revalidatePath(`/warehouses/${number}`);
}
