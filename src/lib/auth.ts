import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";

/**
 * Sign-in. One cookie holds a random token; the database holds only its hash.
 *
 * Every page AND every server action calls requireUser() itself. Hiding a link
 * is not a guard: a stale tab or a form post reaches an action with no page
 * involved.
 */

const COOKIE = "wos_session";
const SESSION_DAYS = 30;

export type User = {
  id: number;
  email: string;
  name: string;
  company: string;
  company_id: number | null;
  company_role: "supplier" | "seller" | null;
  role: "admin" | "member";
};

function hash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const sql = await db();
  const rows = await sql<User[]>`
    SELECT u.id, u.email, u.name, coalesce(c.name, u.company) AS company, u.company_id, c.role AS company_role, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id
    LEFT JOIN companies c ON c.id = u.company_id
    WHERE s.token_hash = ${hash(token)}
      AND s.expires_at > now()
      AND u.archived_at IS NULL
  `;
  return rows[0] ?? null;
}

/** The signed-in person, or a redirect to the sign-in page. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

/** An admin, or a redirect home. */
export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  return user;
}

/**
 * Only admins change anything. Everyone else signed in may look, never edit.
 * Every action that writes calls this, so a hidden button is not the only guard.
 */
export function canEdit(user: User): boolean {
  return user.role === "admin";
}

/** Someone who may edit, or a redirect home. */
export async function requireEditor(): Promise<User> {
  return requireAdmin();
}

export async function hasAnyUser(): Promise<boolean> {
  const sql = await db();
  const rows = await sql`SELECT 1 FROM users LIMIT 1`;
  return rows.length > 0;
}

/** Check an email and password. Returns the user id, or null. */
export async function checkPassword(email: string, password: string): Promise<number | null> {
  const sql = await db();
  const rows = await sql<{ id: number; password_hash: string | null }[]>`
    SELECT id, password_hash FROM users
    WHERE lower(email) = lower(${email.trim()}) AND archived_at IS NULL
  `;
  const row = rows[0];
  // No row, or an invited person who has not chosen a password yet.
  if (!row || !row.password_hash) {
    // Spend the same time as a real check, so a wrong email is not faster.
    await bcrypt.compare(password, "$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinva");
    return null;
  }
  return (await bcrypt.compare(password, row.password_hash)) ? row.id : null;
}

export async function startSession(userId: number): Promise<void> {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const sql = await db();
  await sql`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${hash(token)}, ${userId}, ${expires})
  `;
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) {
    const sql = await db();
    await sql`DELETE FROM sessions WHERE token_hash = ${hash(token)}`;
  }
  store.delete(COOKIE);
}
