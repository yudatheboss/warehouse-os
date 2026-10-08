import { createHash, randomBytes } from "crypto";
import type { Sql } from "./db";

/**
 * Keys for the report inbox. A key files every report it sends into one
 * warehouse. Only its hash is stored, so a key is shown once, when it is made,
 * and a lost key is turned off and replaced, never recovered.
 */

export function newInboxKey(): string {
  return "wos_" + randomBytes(24).toString("base64url");
}

export function hashInboxKey(key: string): string {
  return createHash("sha256").update(key.trim()).digest("hex");
}

export type InboxKey = {
  id: number;
  warehouse_id: number;
  warehouse_number: number;
  warehouse_archived: boolean;
  created_by: number | null;
  company_id: number | null;
};

/** The live key this secret belongs to, or null. */
export async function findInboxKey(sql: Sql, key: string): Promise<InboxKey | null> {
  if (!key.startsWith("wos_")) return null;
  const [k] = await sql<InboxKey[]>`
    SELECT k.id, k.warehouse_id, w.number AS warehouse_number, w.archived_at IS NOT NULL AS warehouse_archived,
           k.created_by, u.company_id
    FROM inbox_keys k JOIN warehouses w ON w.id = k.warehouse_id LEFT JOIN users u ON u.id = k.created_by
    WHERE k.key_hash = ${hashInboxKey(key)} AND k.revoked_at IS NULL
  `;
  return k ?? null;
}
