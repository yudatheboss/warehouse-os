"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { attachUploadedFile } from "@/lib/files";
import { createUploadTarget, MAX_UPLOAD_BYTES, newStoragePath, storageReady } from "@/lib/storage";

/**
 * Step one of an upload: the browser asks for somewhere to put the file, then
 * sends it there itself. The form that owns the file records it afterwards.
 */
export async function prepareUpload(
  filename: string,
  size: number,
): Promise<{ ok: true; url: string; path: string } | { ok: false; error: string }> {
  await requireUser();
  if (!storageReady()) return { ok: false, error: "File storage is not set up yet." };
  if (size > MAX_UPLOAD_BYTES) return { ok: false, error: "That file is over 50MB." };
  try {
    const target = await createUploadTarget(newStoragePath(filename));
    return { ok: true, ...target };
  } catch (e) {
    return { ok: false, error: (e as Error).message || "Could not prepare the upload." };
  }
}

/** What a file can be attached to after the fact, and the table that proves it exists. */
const OWNERS = { sales_report: "sales_reports", delivery: "deliveries", wire: "wires" } as const;

/**
 * Step two, for a file added later to something already saved: record the
 * uploaded file against it. The owner must exist and the file must really be
 * in storage.
 */
export async function attachFile(
  ownerType: string,
  ownerId: number,
  file: { path: string; name: string; size: number; type: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const table = OWNERS[ownerType as keyof typeof OWNERS];
  if (!table || !Number.isInteger(ownerId)) return { ok: false, error: "Nothing to attach it to." };
  const form = new FormData();
  form.set("file_path", file.path);
  form.set("file_name", file.name);
  form.set("file_size", String(file.size));
  form.set("file_type", file.type);
  try {
    const sql = await db();
    await sql.begin(async (tx) => {
      const [found] = await tx.unsafe(`SELECT id FROM ${table} WHERE id = $1`, [ownerId]);
      if (!found) throw new Error("That record does not exist.");
      await attachUploadedFile(tx, form, { type: ownerType, id: ownerId }, user.id);
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message || "Could not attach the file." };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export type FileMatch = { owner: "sales_report" | "delivery" | "wire"; id: number; label: string };

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9#]+/g, " ").trim();

/**
 * Where each dropped file belongs, among records that have no file yet.
 *
 * A sales report is found by the file's fingerprint: a report remembers the
 * SHA-256 of the PDF it was read from. A delivery is found by its reference
 * ("Acme Order #007") and a payment by its confirmation number appearing in
 * the file's name, the longest match winning and never mid-number. A file
 * that matches nothing is left out.
 */
export async function matchFiles(items: { sha: string; name: string }[]): Promise<(FileMatch | null)[]> {
  await requireUser();
  const list = items.slice(0, 500);
  const sql = await db();
  const noFile = (type: string) => sql`NOT EXISTS (SELECT 1 FROM files f WHERE f.owner_type = ${type} AND f.owner_id = x.id AND f.archived_at IS NULL)`;
  const shas = list.map((i) => i.sha).filter((s) => /^[0-9a-f]{64}$/.test(s));
  const reports = await sql<{ id: number; sha: string; on: string | null }[]>`
    SELECT x.id, x.file_sha256 AS sha, to_char(x.report_date, 'Mon FMDD, YYYY') AS on FROM sales_reports x
    WHERE x.file_sha256 = ANY(${shas}) AND ${noFile("sales_report")}
  `;
  const deliveries = await sql<{ id: number; ref: string }[]>`
    SELECT x.id, x.reference AS ref FROM deliveries x WHERE length(x.reference) >= 4 AND ${noFile("delivery")}
  `;
  const wires = await sql<{ id: number; ref: string }[]>`
    SELECT x.id, x.confirmation AS ref FROM wires x WHERE length(x.confirmation) >= 5 AND x.voided_at IS NULL AND ${noFile("wire")}
  `;
  const bySha = new Map(reports.map((r) => [r.sha, r]));
  const named = (name: string, refs: { id: number; ref: string }[]) => {
    const n = ` ${norm(name)} `;
    return refs
      .filter((r) => {
        const k = norm(r.ref);
        const at = n.indexOf(k);
        return k && at > 0 && !/[0-9]/.test(n[at + k.length] ?? "") && !/[a-z0-9]/.test(n[at - 1]);
      })
      .sort((a, b) => b.ref.length - a.ref.length)[0];
  };
  return list.map((it) => {
    const r = bySha.get(it.sha);
    if (r) return { owner: "sales_report", id: r.id, label: `Sales report${r.on ? ` ${r.on}` : ""}` };
    const d = named(it.name, deliveries);
    if (d) return { owner: "delivery", id: d.id, label: d.ref };
    const w = named(it.name, wires);
    if (w) return { owner: "wire", id: w.id, label: `Payment ${w.ref}` };
    return null;
  });
}
