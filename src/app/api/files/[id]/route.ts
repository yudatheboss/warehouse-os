import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { downloadUrl } from "@/lib/storage";

/** Open a stored file. Signed-in people only; the link it hands out lasts 5 minutes. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await currentUser())) return new Response("Sign in first", { status: 401 });
  const { id } = await ctx.params;
  if (!Number.isInteger(Number(id))) return new Response("Not found", { status: 404 });
  const sql = await db();
  const [f] = await sql<{ storage_path: string; filename: string }[]>`
    SELECT storage_path, filename FROM files WHERE id = ${Number(id)}
  `;
  if (!f) return new Response("Not found", { status: 404 });
  const url = await downloadUrl(f.storage_path, f.filename);
  return Response.redirect(new URL(url, _req.url), 302);
}
