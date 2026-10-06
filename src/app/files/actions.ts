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

/**
 * Sales reports with no file yet, found by the PDF's fingerprint. A report
 * remembers the SHA-256 of the file it was read from, so a dropped pile of
 * PDFs can each find their own report.
 */
export async function reportsByFingerprint(shas: string[]): Promise<Record<string, number>> {
  await requireUser();
  const clean = shas.filter((s) => /^[0-9a-f]{64}$/.test(s)).slice(0, 500);
  if (!clean.length) return {};
  const sql = await db();
  const rows = await sql<{ id: number; sha: string }[]>`
    SELECT r.id, r.file_sha256 AS sha FROM sales_reports r
    WHERE r.file_sha256 = ANY(${clean})
      AND NOT EXISTS (SELECT 1 FROM files f WHERE f.owner_type = 'sales_report' AND f.owner_id = r.id AND f.archived_at IS NULL)
  `;
  return Object.fromEntries(rows.map((r) => [r.sha, r.id]));
}
