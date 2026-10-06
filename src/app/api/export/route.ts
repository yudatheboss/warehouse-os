import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { buildExport, GROUP_KEYS, type Group } from "@/lib/export";
import { readLocalExport, storeExport } from "@/lib/storage";

export const maxDuration = 60;

/**
 * Admins only. /api/export?g=sales,money builds a zip of those groups and
 * sends the browser to it. Locally the zip is served from disk (?file=).
 */
export async function GET(req: Request): Promise<Response> {
  const user = await currentUser();
  if (user?.role !== "admin") return new Response("Admins only.", { status: 401 });
  const url = new URL(req.url);

  const file = url.searchParams.get("file");
  if (file && process.env.LOCAL_UPLOAD_DIR) {
    const bytes = await readLocalExport(file);
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${file.replace(/[^A-Za-z0-9._-]/g, "")}"`,
      },
    });
  }

  const groups = (url.searchParams.get("g") ?? "").split(",").filter((g): g is Group => (GROUP_KEYS as string[]).includes(g));
  if (!groups.length) return new Response("Pick at least one group.", { status: 400 });
  try {
    const result = await buildExport(await db(), groups);
    const link = await storeExport(result.name, result.bytes);
    return Response.redirect(new URL(link, url), 303);
  } catch (e) {
    console.error("EXPORT FAILED", e);
    return new Response("The download could not be made. Try again in a minute.", { status: 500 });
  }
}
