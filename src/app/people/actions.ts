"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin, hashPassword } from "@/lib/auth";
import { db, logActivity } from "@/lib/db";
import { MIN_PASSWORD } from "@/lib/rules";

/** People are added and archived. Never deleted: their activity points at them. */

export async function addPerson(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  const name = String(form.get("name") ?? "").trim();
  const company = String(form.get("company") ?? "").trim();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const role = form.get("role") === "admin" ? "admin" : "member";

  const fail = (msg: string): never => redirect("/people?error=" + encodeURIComponent(msg));
  if (!name || !company || !email) fail("Fill in every field.");
  if (password.length < MIN_PASSWORD) fail(`Use a password of at least ${MIN_PASSWORD} characters.`);

  const sql = await db();
  const passwordHash = await hashPassword(password);
  try {
    await sql.begin(async (tx) => {
      const [row] = await tx<{ id: number }[]>`
        INSERT INTO users (email, name, company, role, password_hash)
        VALUES (${email}, ${name}, ${company}, ${role}, ${passwordHash})
        RETURNING id
      `;
      await logActivity(tx, {
        userId: admin.id,
        entity: "user",
        entityId: row.id,
        action: "created",
        after: { email, name, company, role },
      });
    });
  } catch (e) {
    if ((e as { code?: string })?.code === "23505") fail("Someone already has that email.");
    throw e;
  }
  revalidatePath("/people");
  redirect("/people?added=1");
}

export async function setPersonArchived(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = Number(form.get("id"));
  const archive = form.get("archive") === "1";
  if (id === admin.id) redirect("/people?error=" + encodeURIComponent("You cannot archive yourself."));

  const sql = await db();
  await sql.begin(async (tx) => {
    const [before] = await tx<{ archived_at: Date | null }[]>`
      SELECT archived_at FROM users WHERE id = ${id} FOR UPDATE
    `;
    if (!before || Boolean(before.archived_at) === archive) return;
    await tx`UPDATE users SET archived_at = ${archive ? tx`now()` : null} WHERE id = ${id}`;
    // An archived person is signed out everywhere at once.
    if (archive) await tx`DELETE FROM sessions WHERE user_id = ${id}`;
    await logActivity(tx, {
      userId: admin.id,
      entity: "user",
      entityId: id,
      action: archive ? "archived" : "restored",
    });
  });
  revalidatePath("/people");
  redirect("/people");
}
