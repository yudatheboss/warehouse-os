import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { takeBackup } from "@/lib/backup";
import { readBackup } from "@/lib/storage";

export const maxDuration = 60;

/**
 * Vercel Cron calls this every night (vercel.json) with
 * `Authorization: Bearer ${CRON_SECRET}` and a backup is taken.
 * An admin can download one: /api/backup?file=<name>.
 */
export async function GET(req: Request): Promise<Response> {
  const file = new URL(req.url).searchParams.get("file");
  if (file) {
    const user = await currentUser();
    if (user?.role !== "admin") return new Response("Admins only.", { status: 401 });
    const bytes = await readBackup(file);
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${file.replace(/[^A-Za-z0-9._-]/g, "")}"`,
      },
    });
  }
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    const result = await takeBackup(await db());
    return Response.json({ ok: true, ...result });
  } catch (e) {
    // A failed backup must be loud: Vercel shows this in the cron's logs.
    console.error("BACKUP FAILED", e);
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
