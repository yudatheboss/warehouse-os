import { createHash, randomBytes } from "crypto";
import { headers } from "next/headers";
import type { Sql, Tx } from "./db";
import { mailConfigured, passwordEmail, sendMail } from "./email";

/**
 * One-time links to set a password.
 *
 * An invite lasts 7 days, a reset 1 hour. The token exists in two places only:
 * the link itself and, for a moment, the page that shows it to an admin. The
 * database keeps its SHA-256. Making a new link for someone revokes their
 * older unused ones, so only the latest link works.
 */

export type Purpose = "invite" | "reset";

const LIFETIME_HOURS: Record<Purpose, number> = { invite: 24 * 7, reset: 1 };

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The site's own address, from the request, for building links. */
export async function siteUrl(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Make a link for a person. Call inside the transaction that needs it. */
export async function createPasswordLink(
  tx: Tx,
  userId: number,
  purpose: Purpose,
  createdBy: number | null,
): Promise<{ token: string; expiresAt: Date }> {
  await tx`
    UPDATE password_links SET revoked_at = now()
    WHERE user_id = ${userId} AND used_at IS NULL AND revoked_at IS NULL
  `;
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + LIFETIME_HOURS[purpose] * 60 * 60 * 1000);
  await tx`
    INSERT INTO password_links (user_id, token_hash, purpose, created_by, expires_at)
    VALUES (${userId}, ${hashToken(token)}, ${purpose}, ${createdBy}, ${expiresAt})
  `;
  return { token, expiresAt };
}

export function linkPath(token: string): string {
  return `/set-password/${token}`;
}

/**
 * Email the link when email is set up. Returns whether it went. Never throws:
 * a failed email must not undo adding the person, and the admin can still
 * copy the link.
 */
export async function emailPasswordLink(
  to: { email: string; name: string },
  purpose: Purpose,
  token: string,
): Promise<boolean> {
  if (!mailConfigured()) return false;
  const url = (await siteUrl()) + linkPath(token);
  const expires = purpose === "invite" ? "in 7 days" : "in 1 hour";
  const m = passwordEmail(purpose, to.name, url, expires);
  try {
    await sendMail(to.email, m.subject, m.html, m.text);
    return true;
  } catch (e) {
    console.error("password link email failed", e);
    return false;
  }
}

export type LinkLookup = {
  link_id: number;
  user_id: number;
  purpose: Purpose;
  name: string;
  email: string;
};

/** A link that can still be used, or null. */
export async function findUsableLink(sql: Sql | Tx, token: string): Promise<LinkLookup | null> {
  const rows = await sql<LinkLookup[]>`
    SELECT l.id AS link_id, l.user_id, l.purpose, u.name, u.email
    FROM password_links l JOIN users u ON u.id = l.user_id
    WHERE l.token_hash = ${hashToken(token)}
      AND l.used_at IS NULL AND l.revoked_at IS NULL AND l.expires_at > now()
      AND u.archived_at IS NULL
  `;
  return rows[0] ?? null;
}
