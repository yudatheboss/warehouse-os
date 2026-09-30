"use server";

import { redirect } from "next/navigation";
import { db, logActivity } from "@/lib/db";
import { hashPassword, startSession } from "@/lib/auth";
import { findUsableLink } from "@/lib/password-links";
import { MIN_PASSWORD } from "@/lib/rules";

export async function setPassword(form: FormData): Promise<void> {
  const token = String(form.get("token") ?? "");
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const back = `/set-password/${encodeURIComponent(token)}`;
  if (password.length < MIN_PASSWORD) {
    redirect(back + "?error=" + encodeURIComponent(`Use a password of at least ${MIN_PASSWORD} characters.`));
  }
  if (password !== confirm) redirect(back + "?error=" + encodeURIComponent("The two passwords do not match."));

  const passwordHash = await hashPassword(password);
  const sql = await db();
  const userId = await sql.begin(async (tx) => {
    // Re-checked inside the transaction and locked, so a link cannot be used twice.
    const link = await findUsableLink(tx, token);
    if (!link) return null;
    await tx`SELECT id FROM password_links WHERE id = ${link.link_id} FOR UPDATE`;
    const [still] = await tx`SELECT 1 FROM password_links WHERE id = ${link.link_id} AND used_at IS NULL`;
    if (!still) return null;
    await tx`UPDATE password_links SET used_at = now() WHERE id = ${link.link_id}`;
    await tx`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${link.user_id}`;
    // A new password signs out every other device.
    await tx`DELETE FROM sessions WHERE user_id = ${link.user_id}`;
    await logActivity(tx, {
      userId: link.user_id,
      entity: "user",
      entityId: link.user_id,
      action: link.purpose === "invite" ? "accepted invite" : "reset password",
    });
    return link.user_id;
  });

  if (!userId) redirect(back);
  await startSession(userId);
  redirect("/");
}
