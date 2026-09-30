import fs from "fs/promises";
import path from "path";
import { currentUser } from "@/lib/auth";
import { localPath } from "@/lib/storage";

/**
 * Local development stand-in for Supabase Storage. Only active when
 * LOCAL_UPLOAD_DIR is set, which it never is on Vercel.
 */

function enabled(): boolean {
  return Boolean(process.env.LOCAL_UPLOAD_DIR);
}

export async function PUT(req: Request): Promise<Response> {
  if (!enabled()) return new Response("Not found", { status: 404 });
  if (!(await currentUser())) return new Response("Sign in first", { status: 401 });
  const p = new URL(req.url).searchParams.get("path") ?? "";
  const full = localPath(p);
  await fs.mkdir(path.dirname(full), { recursive: true });
  // The browser sends the same multipart body it sends to Supabase.
  const form = await req.formData();
  const file = [...form.values()].find((v): v is File => v instanceof File);
  if (!file) return new Response("No file", { status: 400 });
  await fs.writeFile(full, Buffer.from(await file.arrayBuffer()));
  return Response.json({ Key: p });
}

export async function GET(req: Request): Promise<Response> {
  if (!enabled()) return new Response("Not found", { status: 404 });
  if (!(await currentUser())) return new Response("Sign in first", { status: 401 });
  const p = new URL(req.url).searchParams.get("path") ?? "";
  const data = await fs.readFile(localPath(p)).catch(() => null);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(data, { headers: { "content-type": "application/pdf" } });
}
