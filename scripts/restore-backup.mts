/**
 * Load a Warehouse OS backup into a database.
 *
 *   npx tsx scripts/restore-backup.mts <backup.json.gz> <DATABASE_URL>
 *
 * The target must be EMPTY of data: the app is started against it once first
 * (so its tables exist at the backup's schema version), or it is a fresh
 * database the app has migrated. Refuses a target that already holds users,
 * so it can never be pointed at the live site by mistake and overwrite it.
 * Rows go in inside one transaction with triggers and foreign keys deferred,
 * then every table's count is checked against the backup and id sequences are
 * moved past the restored ids.
 */
import { readFileSync } from "fs";
import { gunzipSync } from "zlib";
import postgres from "postgres";

const [file, url] = process.argv.slice(2);
if (!file || !url) {
  console.error("Usage: npx tsx scripts/restore-backup.mts <backup.json.gz> <DATABASE_URL>");
  process.exit(1);
}
const dump = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as {
  app: string; takenAt: string; schemaVersion: number; counts: Record<string, number>; tables: Record<string, Record<string, unknown>[]>;
};
if (dump.app !== "warehouse-os") throw new Error("Not a Warehouse OS backup.");

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const sql = postgres(url.split("?")[0], { ssl: local ? false : "require", prepare: false, max: 1, onnotice: () => {} });

const [v] = await sql<{ value: string }[]>`SELECT value FROM meta WHERE key = 'schema_version'`;
if (Number(v?.value) !== dump.schemaVersion) {
  throw new Error(`The target is at schema ${v?.value}, the backup at ${dump.schemaVersion}. Run the app version that matches first.`);
}
const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users`;
if (n > 0) throw new Error("The target already has people in it. Restore only into an empty database.");

const names = Object.keys(dump.tables).filter((t) => t !== "meta");
await sql.begin(async (tx) => {
  await tx`SET LOCAL session_replication_role = replica`; // no FK checks while loading in any order
  // Clear what the app's first start seeded (the starting products, their activity rows).
  for (const t of names) await tx.unsafe(`DELETE FROM "${t}"`);
  for (const t of names) {
    const rows = dump.tables[t];
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map((r) =>
        Object.fromEntries(Object.entries(r).map(([k, val]) => [k, val !== null && typeof val === "object" && !Array.isArray(val) ? tx.json(val as never) : val])),
      );
      await tx`INSERT INTO ${tx(t)} ${tx(chunk)}`;
    }
  }
  for (const t of names) {
    const [{ c }] = await tx.unsafe(`SELECT count(*)::int AS c FROM "${t}"`);
    if (c !== dump.counts[t]) throw new Error(`${t}: ${c} rows restored, the backup has ${dump.counts[t]}. Nothing was kept.`);
  }
  // Ids handed out after the restore must not collide with restored ones.
  const seqs = await tx<{ t: string; col: string; seq: string }[]>`
    SELECT c.table_name AS t, c.column_name AS col, pg_get_serial_sequence(quote_ident(c.table_name), c.column_name) AS seq
    FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.column_default LIKE 'nextval%'
  `;
  for (const s of seqs) {
    if (!s.seq) continue;
    await tx.unsafe(`SELECT setval('${s.seq}', COALESCE((SELECT max("${s.col}") FROM "${s.t}"), 0) + 1, false)`);
  }
});
console.log(`Restored ${Object.values(dump.counts).reduce((a, b) => a + b, 0)} rows in ${names.length} tables, taken ${dump.takenAt}.`);
await sql.end();
