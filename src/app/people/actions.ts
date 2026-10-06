"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { db, logActivity } from "@/lib/db";
import { createPasswordLink, emailPasswordLink, type Purpose } from "@/lib/password-links";
import { companyByName } from "@/lib/companies";
import { takeBackup } from "@/lib/backup";

/**
 * People are invited, never given a password by an admin. Adding someone
 * creates an invite link; they choose their own password. People are archived,
 * never deleted: their activity points at them.
 */

/** Back to People, showing the link that was just made so it can be copied. */
function showLink(token: string, name: string, sent: boolean, purpose: Purpose): never {
  const q = new URLSearchParams({ link: token, who: name, sent: sent ? "1" : "0", kind: purpose });
  redirect("/people?" + q.toString());
}

export async function addPerson(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  const name = String(form.get("name") ?? "").trim();
  const companyPick = String(form.get("company_id") ?? "");
  const newCompany = String(form.get("company_name") ?? "").trim();
  const companyRole = form.get("company_role") === "supplier" ? "supplier" : "seller";
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const role = form.get("role") === "admin" ? "admin" : "member";

  const fail = (msg: string): never => redirect("/people?error=" + encodeURIComponent(msg));
  if (!name || !email || (companyPick === "new" && !newCompany)) fail("Fill in every field.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("That email address does not look right.");

  const sql = await db();
  let token = "";
  try {
    token = await sql.begin(async (tx) => {
      // A company picked from the list, or a new one made with its role.
      let c: { id: number; name: string; role: string | null } | undefined;
      if (companyPick === "new") {
        c = await companyByName(tx, newCompany, admin.id);
        if (!c.role) {
          await tx`UPDATE companies SET role = ${companyRole} WHERE id = ${c.id}`;
          await logActivity(tx, { userId: admin.id, entity: "company", entityId: c.id, action: "edited",
            before: { role: null }, after: { role: companyRole } });
        }
      } else {
        [c] = await tx<{ id: number; name: string; role: string | null }[]>`
          SELECT id, name, role FROM companies WHERE id = ${Number(companyPick)} AND archived_at IS NULL`;
      }
      if (!c) throw new Error("Pick the company.");
      const company = c.name;
      const [row] = await tx<{ id: number }[]>`
        INSERT INTO users (email, name, company, company_id, role, password_hash)
        VALUES (${email}, ${name}, ${company}, ${c.id}, ${role}, NULL)
        RETURNING id
      `;
      await logActivity(tx, {
        userId: admin.id,
        entity: "user",
        entityId: row.id,
        action: "invited",
        after: { email, name, company, role },
      });
      return (await createPasswordLink(tx, row.id, "invite", admin.id)).token;
    });
  } catch (e) {
    if ((e as { code?: string })?.code === "23505") fail("Someone already has that email.");
    if ((e as Error).message === "Pick the company.") fail("Pick the company.");
    throw e;
  }
  const sent = await emailPasswordLink({ email, name }, "invite", token);
  revalidatePath("/people");
  showLink(token, name, sent, "invite");
}

/** A fresh link for someone: a new invite if they never set a password, else a reset. */
export async function sendPasswordLink(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = Number(form.get("id"));
  const sql = await db();
  const result = await sql.begin(async (tx) => {
    const [u] = await tx<{ id: number; name: string; email: string; password_hash: string | null; archived_at: Date | null }[]>`
      SELECT id, name, email, password_hash, archived_at FROM users WHERE id = ${id} FOR UPDATE
    `;
    if (!u || u.archived_at) return null;
    const purpose: Purpose = u.password_hash ? "reset" : "invite";
    const { token } = await createPasswordLink(tx, u.id, purpose, admin.id);
    await logActivity(tx, { userId: admin.id, entity: "user", entityId: u.id, action: `${purpose} link made` });
    return { token, purpose, name: u.name, email: u.email };
  });
  if (!result) redirect("/people?error=" + encodeURIComponent("That person is archived or does not exist."));
  const sent = await emailPasswordLink({ email: result.email, name: result.name }, result.purpose, result.token);
  showLink(result.token, result.name, sent, result.purpose);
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
    if (archive) {
      // Archived means out everywhere at once: signed out, and no link works.
      await tx`DELETE FROM sessions WHERE user_id = ${id}`;
      await tx`UPDATE password_links SET revoked_at = now() WHERE user_id = ${id} AND used_at IS NULL AND revoked_at IS NULL`;
    }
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

/** Set whether a company supplies or sells. Every report and wire follows it. */
export async function setCompanyRole(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = Number(form.get("company"));
  const role = form.get("role") === "supplier" ? "supplier" : form.get("role") === "seller" ? "seller" : null;
  if (!role) redirect("/people");
  const sql = await db();
  await sql.begin(async (tx) => {
    const [before] = await tx<{ role: string | null }[]>`SELECT role FROM companies WHERE id = ${id} FOR UPDATE`;
    if (!before || before.role === role) return;
    await tx`UPDATE companies SET role = ${role} WHERE id = ${id}`;
    await logActivity(tx, { userId: admin.id, entity: "company", entityId: id, action: "edited",
      before: { role: before.role }, after: { role } });
  });
  revalidatePath("/people");
  redirect("/people?roles=1#companies");
}

/** Take a backup now, on top of the nightly one. */
export async function backupNow(): Promise<void> {
  await requireAdmin();
  let problem: string | null = null;
  try {
    await takeBackup(await db());
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) redirect("/people?error=" + encodeURIComponent("The backup failed: " + problem) + "#backups");
  redirect("/people?backedup=1#backups");
}
