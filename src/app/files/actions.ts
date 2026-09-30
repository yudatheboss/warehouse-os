"use server";

import { requireUser } from "@/lib/auth";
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
