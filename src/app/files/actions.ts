"use server";

import { revalidatePath } from "next/cache";
import { requireEditor } from "@/lib/auth";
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
  await requireEditor();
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
// wire: the payment itself; wire_receipt: the confirmation sent back that it arrived.
const OWNERS = { sales_report: "sales_reports", delivery: "deliveries", wire: "wires", wire_receipt: "wires" } as const;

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
  const user = await requireEditor();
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
