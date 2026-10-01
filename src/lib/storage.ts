import { randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Where uploaded files live.
 *
 * Production: a private Supabase Storage bucket. The browser uploads straight
 * to Supabase through a one-time signed URL, so a large scanned manifest never
 * passes through a Vercel function (which caps a request at 4.5MB). Files are
 * read back through a short-lived signed URL, handed out only to a signed-in
 * user by /api/files/[id].
 *
 * Local development: when LOCAL_UPLOAD_DIR is set, the same flow runs against
 * a folder on disk through /api/local-upload. It is never set on Vercel.
 *
 * Credentials: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and
 * SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY). The Supabase ↔ Vercel
 * integration sets these.
 */

export const BUCKET = "files";
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

function supabaseUrl(): string | undefined {
  return process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
}
function serviceKey(): string | undefined {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
}
function localDir(): string | undefined {
  return process.env.LOCAL_UPLOAD_DIR;
}

export function storageReady(): boolean {
  return Boolean(localDir() || (supabaseUrl() && serviceKey()));
}

let client: SupabaseClient | undefined;
let bucketChecked = false;

function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(supabaseUrl()!, serviceKey()!, { auth: { persistSession: false } });
  }
  return client;
}

async function ensureBucket(): Promise<void> {
  if (bucketChecked) return;
  const { data } = await supabase().storage.getBucket(BUCKET);
  if (!data) {
    const { error } = await supabase().storage.createBucket(BUCKET, { public: false });
    if (error && !/already exists/i.test(error.message)) throw new Error(error.message);
  }
  bucketChecked = true;
}

/** A path nobody can guess or collide with: uploads/2026/09/<uuid>-<name>. */
export function newStoragePath(filename: string): string {
  const safe = filename.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "file";
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `uploads/${d.getFullYear()}/${month}/${randomUUID()}-${safe}`;
}

export type UploadTarget = { url: string; path: string };

/** A URL the browser can PUT the file to, once. */
export async function createUploadTarget(storagePath: string): Promise<UploadTarget> {
  if (localDir()) {
    return { url: `/api/local-upload?path=${encodeURIComponent(storagePath)}`, path: storagePath };
  }
  await ensureBucket();
  const { data, error } = await supabase().storage.from(BUCKET).createSignedUploadUrl(storagePath);
  if (error || !data) throw new Error(error?.message ?? "Could not prepare the upload.");
  return { url: data.signedUrl, path: storagePath };
}

/** Whether a file really arrived at this path. */
export async function fileExists(storagePath: string): Promise<boolean> {
  if (localDir()) {
    return fs
      .stat(localPath(storagePath))
      .then(() => true)
      .catch(() => false);
  }
  const { data } = await supabase().storage.from(BUCKET).exists(storagePath);
  return Boolean(data);
}

/** The file's bytes, read on the server (to parse an uploaded report). */
export async function readStoredFile(storagePath: string): Promise<Uint8Array> {
  if (localDir()) return new Uint8Array(await fs.readFile(localPath(storagePath)));
  const { data, error } = await supabase().storage.from(BUCKET).download(storagePath);
  if (error || !data) throw new Error(error?.message ?? "Could not read the file.");
  return new Uint8Array(await data.arrayBuffer());
}

/** A link that opens the file for the next few minutes. */
export async function downloadUrl(storagePath: string, filename: string): Promise<string> {
  if (localDir()) return `/api/local-upload?path=${encodeURIComponent(storagePath)}`;
  const { data, error } = await supabase()
    .storage.from(BUCKET)
    .createSignedUrl(storagePath, 300, { download: false });
  if (error || !data) throw new Error(error?.message ?? `Could not open ${filename}.`);
  return data.signedUrl;
}

// ---------------------------------------------------------- local only ----

export function localPath(storagePath: string): string {
  const root = path.resolve(localDir()!);
  const full = path.resolve(root, storagePath);
  if (!full.startsWith(root + path.sep)) throw new Error("Bad path");
  return full;
}
