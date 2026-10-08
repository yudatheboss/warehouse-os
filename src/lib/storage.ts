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

// ------------------------------------------------------------- backups ----
/* Backups live in their own private bucket, "backups", never in "files": a
   person can open a file through /api/files, and must never be able to reach
   a whole-database dump that way. Locally they go to LOCAL_UPLOAD_DIR/backups. */

export const BACKUP_BUCKET = "backups";
let backupBucketChecked = false;

async function ensureBackupBucket(): Promise<void> {
  if (backupBucketChecked) return;
  const { data } = await supabase().storage.getBucket(BACKUP_BUCKET);
  if (!data) {
    const { error } = await supabase().storage.createBucket(BACKUP_BUCKET, { public: false });
    if (error && !/already exists/i.test(error.message)) throw new Error(error.message);
  }
  backupBucketChecked = true;
}

function localBackupDir(): string {
  return path.join(path.resolve(localDir()!), "backups");
}

export async function putBackup(name: string, bytes: Uint8Array): Promise<void> {
  if (localDir()) {
    await fs.mkdir(localBackupDir(), { recursive: true });
    await fs.writeFile(path.join(localBackupDir(), name), bytes);
    return;
  }
  await ensureBackupBucket();
  const { error } = await supabase()
    .storage.from(BACKUP_BUCKET)
    .upload(name, bytes, { contentType: "application/gzip", upsert: false });
  if (error) throw new Error(error.message);
}

export type StoredBackup = { name: string; size: number };

/** Every backup kept, newest first. Names sort by time: warehouse-os-<iso>.json.gz. */
export async function listBackups(): Promise<StoredBackup[]> {
  if (localDir()) {
    const names = await fs.readdir(localBackupDir()).catch(() => [] as string[]);
    const out = await Promise.all(
      names.filter((n) => n.endsWith(".json.gz")).map(async (n) => ({
        name: n,
        size: (await fs.stat(path.join(localBackupDir(), n))).size,
      })),
    );
    return out.sort((a, b) => b.name.localeCompare(a.name));
  }
  await ensureBackupBucket();
  const { data, error } = await supabase()
    .storage.from(BACKUP_BUCKET)
    .list("", { limit: 1000, sortBy: { column: "name", order: "desc" } });
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter((o) => o.name.endsWith(".json.gz"))
    .map((o) => ({ name: o.name, size: Number((o.metadata as { size?: number } | null)?.size ?? 0) }));
}

export async function removeBackups(names: string[]): Promise<void> {
  if (!names.length) return;
  if (localDir()) {
    await Promise.all(names.map((n) => fs.rm(path.join(localBackupDir(), path.basename(n)), { force: true })));
    return;
  }
  const { error } = await supabase().storage.from(BACKUP_BUCKET).remove(names);
  if (error) throw new Error(error.message);
}

export async function readBackup(name: string): Promise<Uint8Array> {
  const safe = path.basename(name);
  if (localDir()) return new Uint8Array(await fs.readFile(path.join(localBackupDir(), safe)));
  const { data, error } = await supabase().storage.from(BACKUP_BUCKET).download(safe);
  if (error || !data) throw new Error(error?.message ?? "Could not read the backup.");
  return new Uint8Array(await data.arrayBuffer());
}

// ------------------------------------------------------------- exports ----
/* A picked download is built once, stored beside the backups under exports/,
   and handed out through a link that works for a few minutes. Only the newest
   is kept. A large zip never passes through a Vercel response. */

export async function storeExport(name: string, bytes: Uint8Array): Promise<string> {
  const key = `exports/${path.basename(name)}`;
  if (localDir()) {
    await fs.mkdir(path.join(localBackupDir(), "exports"), { recursive: true });
    await fs.writeFile(path.join(localBackupDir(), key), bytes);
    return `/api/export?file=${encodeURIComponent(path.basename(name))}`;
  }
  await ensureBackupBucket();
  const bucket = supabase().storage.from(BACKUP_BUCKET);
  const { data: old } = await bucket.list("exports", { limit: 100 });
  const { error } = await bucket.upload(key, bytes, { contentType: "application/zip", upsert: true });
  if (error) throw new Error(error.message);
  const stale = (old ?? []).map((o) => `exports/${o.name}`).filter((k) => k !== key);
  if (stale.length) await bucket.remove(stale);
  const { data, error: e2 } = await bucket.createSignedUrl(key, 300, { download: path.basename(name) });
  if (e2 || !data) throw new Error(e2?.message ?? "Could not make the download link.");
  return data.signedUrl;
}

/** Local only: the stored export's bytes. */
export async function readLocalExport(name: string): Promise<Uint8Array> {
  return new Uint8Array(await fs.readFile(path.join(localBackupDir(), "exports", path.basename(name))));
}

// ------------------------------------------------------- server writes ----

/**
 * Save bytes the server already holds (a report pushed by the seller's
 * software) at storagePath. Browser uploads never come through here; they go
 * straight to storage through createUploadTarget.
 */
export async function putStoredFile(storagePath: string, bytes: Uint8Array, contentType: string): Promise<void> {
  if (localDir()) {
    const full = localPath(storagePath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, bytes);
    return;
  }
  await ensureBucket();
  const { error } = await supabase().storage.from(BUCKET).upload(storagePath, bytes, { contentType, upsert: false });
  if (error) throw new Error(error.message);
}
