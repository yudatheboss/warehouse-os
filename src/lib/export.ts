import { zipSync, strToU8 } from "fflate";
import type { Sql } from "./db";
import { SCHEMA_VERSION } from "./db";
import { readStoredFile } from "./storage";

/**
 * A download of the data, picked by group. Each table comes out as a CSV a
 * spreadsheet or a model can read, the uploaded PDFs come out as themselves,
 * and a README says what everything is. Tables are found at run time, so a
 * table added later lands in "Everything" without anyone listing it.
 *
 * Never included: sign-ins, password links, password hashes, and the
 * *_backup_* / *_stage tables (copies made before a data change, not data).
 */

export const GROUPS = {
  sales: { label: "Sales", hint: "Reports and every order", tables: ["sales_reports", "sale_lines", "listing_names"] },
  stock: { label: "Stock", hint: "Products, warehouses, deliveries", tables: ["products", "warehouses", "deliveries", "movements"] },
  money: { label: "Money", hint: "Payments, rent, returns", tables: ["wires"] },
  people: { label: "People", hint: "Companies and who is in them", tables: ["companies", "users"] },
  activity: { label: "History", hint: "Who changed what, and when", tables: ["activity"] },
  files: { label: "PDFs", hint: "Every uploaded document", tables: ["files"] },
} as const;

export type Group = keyof typeof GROUPS;
export const GROUP_KEYS = Object.keys(GROUPS) as Group[];

const NEVER = new Set(["sessions", "password_links", "meta"]);
const HIDDEN_COLUMNS: Record<string, string[]> = { users: ["password_hash"] };
const isCopy = (t: string) => /_backup_|_backup$|_stage$/.test(t);

export async function exportTables(sql: Sql, groups: Group[]): Promise<string[]> {
  const all = (await sql<{ name: string }[]>`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`)
    .map((r) => r.name)
    .filter((n) => !NEVER.has(n) && !isCopy(n));
  const grouped = new Set<string>(GROUP_KEYS.flatMap((g) => GROUPS[g].tables));
  const everything = GROUP_KEYS.every((g) => groups.includes(g));
  const wanted = new Set<string>(groups.flatMap((g) => GROUPS[g].tables));
  return all.filter((t) => wanted.has(t) || (everything && !grouped.has(t)));
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  return [columns.join(","), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";
}

export type ExportResult = { name: string; bytes: Uint8Array; tables: number; rows: number; pdfs: number };

export async function buildExport(sql: Sql, groups: Group[]): Promise<ExportResult> {
  const tables = await exportTables(sql, groups);
  const out: Record<string, Uint8Array> = {};
  const counts: Record<string, number> = {};
  let fileRows: { id: number; storage_path: string; filename: string; owner_type: string; owner_id: number }[] = [];

  // One read-only snapshot, so every table is from the same moment. Read one table at a time.
  await sql.begin("ISOLATION LEVEL REPEATABLE READ READ ONLY", async (tx) => {
    for (const t of tables) {
      const cols = (
        await tx<{ column_name: string }[]>`
          SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = ${t} ORDER BY ordinal_position`
      )
        .map((c) => c.column_name)
        .filter((c) => !(HIDDEN_COLUMNS[t] ?? []).includes(c));
      const rows = await tx.unsafe(`SELECT ${cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(", ")} FROM "${t.replace(/"/g, '""')}" ORDER BY 1`);
      counts[t] = rows.length;
      out[`data/${t}.csv`] = strToU8(toCsv(rows as Record<string, unknown>[], cols));
      if (t === "files") fileRows = rows as unknown as typeof fileRows;
    }
  });

  let pdfs = 0;
  if (groups.includes("files")) {
    for (const f of fileRows) {
      const bytes = await readStoredFile(f.storage_path).catch(() => null);
      if (!bytes) continue;
      out[`files/${f.owner_type}-${f.owner_id}/${f.id}-${f.filename.replace(/[^A-Za-z0-9._ -]+/g, "_")}`] = bytes;
      pdfs++;
    }
  }

  const parties = await sql<{ name: string; role: string }[]>`SELECT name, role FROM companies WHERE role IS NOT NULL ORDER BY role DESC`;
  const takenAt = new Date().toISOString();
  const rows = Object.values(counts).reduce((a, b) => a + b, 0);
  out["README.txt"] = strToU8(readme(takenAt, groups, counts, pdfs, parties));
  const name = `warehouse-os-${groups.length === GROUP_KEYS.length ? "everything" : groups.join("-")}-${takenAt.slice(0, 10)}.zip`;
  // PDFs are already compressed; packing them again only costs time.
  const bytes = zipSync(out, { level: 6, mtime: new Date() });
  return { name, bytes, tables: tables.length, rows, pdfs };
}

function readme(
  takenAt: string,
  groups: Group[],
  counts: Record<string, number>,
  pdfs: number,
  parties: { name: string; role: string }[],
): string {
  return `Warehouse OS data, taken ${takenAt} (schema version ${SCHEMA_VERSION}).

Included: ${groups.map((g) => GROUPS[g].label).join(", ")}.

data/<table>.csv is one file per table, every row, first line is the column names.
files/ holds the uploaded documents; data/files.csv says what each one belongs to
(owner_type and owner_id point at a row, e.g. sales_report 12 is sales_reports.id 12).

Money is in cents: 12345 means $123.45.
${parties.map((c) => `${c.name} is the ${c.role}.`).join(" ")}
wires is the ledger: from_company_id paid to_company_id. kind is payment or expense.
sale_lines.status: sold counts; skipped is a summary line replaced by the order lines
beside it, or a line from a discarded report; duplicate was already counted elsewhere.
sale_lines.channel is read from the order number: 18+ digits is TikTok, letters and
digits is Whatnot, empty means the statement printed no order number.

Rows per table:
${Object.entries(counts)
  .map(([t, n]) => `  ${t}: ${n}`)
  .join("\n")}
Documents: ${pdfs}
`;
}
