"use server";

import { redirect } from "next/navigation";
import { db, logActivity } from "@/lib/db";
import { hashPassword, startSession } from "@/lib/auth";
import { MIN_PASSWORD } from "@/lib/rules";

export async function createFirstAdmin(form: FormData): Promise<void> {
  const name = String(form.get("name") ?? "").trim();
  const company = String(form.get("company") ?? "").trim();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");

  const fail = (msg: string): never => redirect("/setup?error=" + encodeURIComponent(msg));
  if (!name || !company || !email) fail("Fill in every field.");
  if (password.length < MIN_PASSWORD) fail(`Use a password of at least ${MIN_PASSWORD} characters.`);

  const sql = await db();
  const passwordHash = await hashPassword(password);

  /* The "nobody exists yet" check happens inside the insert's transaction, so
     two people opening /setup at once cannot both become the first admin. */
  const userId = await sql.begin(async (tx) => {
    await tx`LOCK TABLE users IN EXCLUSIVE MODE`;
    const existing = await tx`SELECT 1 FROM users LIMIT 1`;
    if (existing.length) return null;
    const [row] = await tx<{ id: number }[]>`
      INSERT INTO users (email, name, company, role, password_hash)
      VALUES (${email}, ${name}, ${company}, 'admin', ${passwordHash})
      RETURNING id
    `;
    await logActivity(tx, {
      userId: row.id,
      entity: "user",
      entityId: row.id,
      action: "created",
      after: { email, name, company, role: "admin" },
    });
    return row.id;
  });

  if (!userId) redirect("/login");
  await startSession(userId);
  redirect("/");
}
