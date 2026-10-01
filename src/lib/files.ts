import type { Tx } from "./db";
import { logActivity } from "./db";
import { fileExists } from "./storage";

/**
 * Record an uploaded file against what it belongs to, from the hidden fields
 * FileUpload put in the form. Returns the file's id, or null when no file was
 * chosen. The file
 * must really be in storage: a path typed into a form is not trusted.
 */
export async function attachUploadedFile(
  tx: Tx,
  form: FormData,
  owner: { type: string; id: number },
  userId: number,
): Promise<number | null> {
  const storagePath = String(form.get("file_path") ?? "");
  if (!storagePath) return null;
  if (!storagePath.startsWith("uploads/") || storagePath.includes("..")) throw new Error("Bad file path");
  if (!(await fileExists(storagePath))) throw new Error("The file did not finish uploading.");

  const filename = String(form.get("file_name") ?? "file").slice(0, 200);
  const size = Number(form.get("file_size") ?? 0) || 0;
  const type = String(form.get("file_type") ?? "").slice(0, 100);
  const [row] = await tx<{ id: number }[]>`
    INSERT INTO files (owner_type, owner_id, storage_path, filename, content_type, size_bytes, uploaded_by)
    VALUES (${owner.type}, ${owner.id}, ${storagePath}, ${filename}, ${type}, ${size}, ${userId})
    RETURNING id
  `;
  await logActivity(tx, {
    userId,
    entity: owner.type,
    entityId: owner.id,
    action: "file added",
    after: { file_id: row.id, filename },
  });
  return row.id;
}
