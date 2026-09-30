"use server";

import { redirect } from "next/navigation";
import { db, logActivity } from "@/lib/db";
import { mailConfigured } from "@/lib/email";
import { createPasswordLink, emailPasswordLink } from "@/lib/password-links";

/**
 * Email a reset link. The page says the same thing whether or not the email
 * has an account, so it cannot be used to find out who does.
 */
export async function requestReset(form: FormData): Promise<void> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!mailConfigured() || !email) redirect("/forgot?sent=1");

  const sql = await db();
  const found = await sql.begin(async (tx) => {
    const [u] = await tx<{ id: number; name: string; email: string; password_hash: string | null }[]>`
      SELECT id, name, email, password_hash FROM users
      WHERE lower(email) = ${email} AND archived_at IS NULL FOR UPDATE
    `;
    if (!u) return null;
    /* No more than one emailed link per person every 2 minutes, so the form
       cannot be used to flood someone's inbox. */
    const [recent] = await tx`
      SELECT 1 FROM password_links WHERE user_id = ${u.id} AND created_at > now() - interval '2 minutes'
    `;
    if (recent) return null;
    const purpose = u.password_hash ? "reset" : "invite";
    const { token } = await createPasswordLink(tx, u.id, purpose, null);
    await logActivity(tx, { userId: null, entity: "user", entityId: u.id, action: `${purpose} link requested` });
    return { ...u, purpose, token } as const;
  });
  if (found) await emailPasswordLink({ email: found.email, name: found.name }, found.purpose, found.token);
  redirect("/forgot?sent=1");
}
