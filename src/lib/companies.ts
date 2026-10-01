import type { Sql, Tx } from "./db";
import { logActivity } from "./db";

/**
 * The parties. A company supplies or sells; people belong to one. Money and
 * reports always run seller → supplier, so the app fills both in and nobody
 * picks themselves from a list.
 */

export type Company = { id: number; name: string; role: "supplier" | "seller" | null };

export async function companies(sql: Sql | Tx): Promise<Company[]> {
  return sql<Company[]>`SELECT id, name, role FROM companies WHERE archived_at IS NULL ORDER BY lower(name)`;
}

/**
 * Who sold and who supplied, for something entered by a person of
 * `companyId`. Their own company fills its side; the other side is the one
 * company with that role (the first, if more are ever added). Null for a side
 * no company holds yet.
 */
export async function parties(
  sql: Sql | Tx,
  companyId: number | null,
): Promise<{ seller: Company | null; supplier: Company | null }> {
  const all = await companies(sql);
  const mine = all.find((c) => c.id === companyId);
  const pick = (role: "seller" | "supplier") => (mine?.role === role ? mine : all.find((c) => c.role === role) ?? null);
  return { seller: pick("seller"), supplier: pick("supplier") };
}

/** The company with this name, made if it is new. Names match whatever the case. */
export async function companyByName(tx: Tx, name: string, userId: number | null): Promise<Company> {
  const [found] = await tx<Company[]>`SELECT id, name, role FROM companies WHERE lower(name) = lower(${name})`;
  if (found) return found;
  const [made] = await tx<Company[]>`
    INSERT INTO companies (name, created_by) VALUES (${name}, ${userId}) RETURNING id, name, role
  `;
  await logActivity(tx, { userId, entity: "company", entityId: made.id, action: "created", after: { name } });
  return made;
}
