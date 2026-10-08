import { db } from "@/lib/db";
import { pushKeyProblem } from "@/lib/push-key";

/**
 * GET /api/push/warehouses: the warehouses a pushed report can go to, so the
 * seller's software can offer them in a list. Key required (see push-key.ts).
 */
export async function GET(req: Request): Promise<Response> {
  const problem = pushKeyProblem(req);
  if (problem) return Response.json({ error: problem }, { status: 401 });
  const sql = await db();
  const rows = await sql<{ number: number; name: string; city: string; state: string }[]>`
    SELECT number, name, city, state FROM warehouses
    WHERE archived_at IS NULL AND number IS NOT NULL
    ORDER BY number
  `;
  return Response.json({ warehouses: rows });
}
