import { gzipSync } from "zlib";
import type { Sql } from "./db";
import { SCHEMA_VERSION } from "./db";
import { listBackups, putBackup, removeBackups } from "./storage";

/**
 * The nightly backup: every table, whole rows, in one gzipped JSON file in the
 * private "backups" bucket. Tables are found in the database at run time, so a
 * table added later is backed up without anyone remembering to list it; only
 * a deliberate decision leaves one out (SKIP). The newest KEEP are kept.
 *
 * Restore with `npx tsx scripts/restore-backup.mts <file> <DATABASE_URL>`.
 */

/** Left out on purpose: sign-ins and one-time password links are short-lived, and restoring old ones would be wrong. */
const SKIP = new Set(["sessions", "password_links"]);
export const KEEP = 60;

export type BackupResult = { name: string; tables: number; rows: number; bytes: number; removed: number };

export async function takeBackup(sql: Sql): Promise<BackupResult> {
  const names = (
    await sql<{ name: string }[]>`
      SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
    `
  )
    .map((r) => r.name)
    .filter((n) => !SKIP.has(n));

  // One read-only snapshot, so every table is from the same moment.
  const tables: Record<string, unknown[]> = {};
  await sql.begin("ISOLATION LEVEL REPEATABLE READ READ ONLY", async (tx) => {
    for (const n of names) tables[n] = await tx.unsafe(`SELECT * FROM "${n.replace(/"/g, '""')}"`);
  });
  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  const rows = Object.values(counts).reduce((t, n) => t + n, 0);
  const takenAt = new Date().toISOString();
  const body = JSON.stringify({ app: "warehouse-os", takenAt, schemaVersion: SCHEMA_VERSION, rowCount: rows, counts, tables });
  const gz = gzipSync(body, { level: 9 });

  const name = `warehouse-os-${takenAt.replace(/[:.]/g, "-")}.json.gz`;
  await putBackup(name, gz);

  // Keep the newest KEEP. A backup is only removed after a newer one is safely stored.
  const all = await listBackups();
  const old = all.slice(KEEP).map((b) => b.name);
  await removeBackups(old);
  return { name, tables: names.length, rows, bytes: gz.length, removed: old.length };
}

/** When a backup name was taken: warehouse-os-2026-10-05T07-00-00-123Z.json.gz. */
export function backupTime(name: string): Date | null {
  const m = /(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/.exec(name);
  return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : null;
}
