"use server";

import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireEditor } from "@/lib/auth";
import { db, logActivity } from "@/lib/db";

/**
 * Link every counted sale of one listing name to a product, after the fact.
 * The lines get the product, each report takes the units off stock (one
 * movement per report, dated with the report, the same as confirming does),
 * and the name is remembered so the next upload links itself. Only lines that
 * have no product yet are touched; a line already linked is never moved.
 */
export async function linkListing(form: FormData): Promise<void> {
  const user = await requireEditor();
  const key = String(form.get("key") ?? "");
  const productId = Number(form.get("product_id"));
  const back = "/sales/unlinked";
  const fail = (msg: string): never => redirect(back + "?error=" + encodeURIComponent(msg));
  if (!key) fail("Nothing to link.");
  if (!Number.isInteger(productId) || productId <= 0) fail("Pick a product first.");

  const sql = await db();
  let linked = 0;
  let problem: string | null = null;
  await sql.begin(async (tx) => {
    const [p] = await tx<{ id: number; pack_size: number | null; piece_name: string | null; archived_at: Date | null }[]>`
      SELECT id, pack_size, piece_name, archived_at FROM products WHERE id = ${productId} FOR UPDATE`;
    if (!p || p.archived_at) {
      problem = "That product does not exist.";
      return;
    }
    // Only a product set up as a bundle (counted by the piece) takes more than
    // one off stock per sale; anything else is always 1, whatever is sent.
    const typed = Number(form.get("pieces_per_sale"));
    const size = !p.piece_name ? 1 : Number.isInteger(typed) && typed >= 1 ? typed : p.pack_size || 0;
    if (!Number.isInteger(size) || size < 1) {
      problem = "Say how many pieces one sale of this name is.";
      return;
    }
    const lines = await tx<{ id: number; report_id: number; qty: number; example: string }[]>`
      UPDATE sale_lines l SET product_id = ${productId}, pieces_per_sale = ${size}
      FROM sales_reports r
      WHERE r.id = l.report_id AND r.status = 'confirmed' AND l.status = 'sold' AND l.qty > 0
        AND l.product_id IS NULL AND l.listing_key = ${key}
      RETURNING l.id, l.report_id, l.qty, l.listing_name AS example
    `;
    if (!lines.length) {
      problem = "Those sales are already linked.";
      return;
    }
    const perReport = new Map<number, number>();
    for (const l of lines) perReport.set(l.report_id, (perReport.get(l.report_id) ?? 0) + l.qty * size);
    for (const [reportId, units] of perReport) {
      await tx`
        INSERT INTO movements (event_id, warehouse_id, product_id, qty, state, kind, report_id, at, created_by)
        SELECT ${randomUUID()}, r.warehouse_id, ${productId}, ${-units}, 'processed', 'sold', r.id,
               coalesce(r.report_date::timestamp + interval '16 hours', r.confirmed_at, now()), ${user.id}
        FROM sales_reports r WHERE r.id = ${reportId}
      `;
    }
    await tx`
      INSERT INTO listing_names (key, example, product_id, pieces_per_sale, created_by, updated_by)
      VALUES (${key}, ${lines[0].example}, ${productId}, ${size}, ${user.id}, ${user.id})
      ON CONFLICT (key) DO UPDATE SET product_id = EXCLUDED.product_id, pieces_per_sale = EXCLUDED.pieces_per_sale,
        updated_at = now(), updated_by = EXCLUDED.updated_by
    `;
    linked = lines.reduce((t, l) => t + l.qty, 0);
    await logActivity(tx, {
      userId: user.id,
      entity: "product",
      entityId: productId,
      action: "sales linked",
      after: { listing: lines[0].example, lines: lines.length, units: linked, reports: perReport.size, pieces_per_sale: size },
    });
  });
  if (problem) fail(problem);
  revalidatePath("/", "layout");
  redirect(back + "?linked=" + linked);
}
