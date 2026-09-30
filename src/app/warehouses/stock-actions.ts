"use server";

import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db, logActivity, type Tx } from "@/lib/db";
import { unprocessedCount } from "@/lib/stock";
import { attachUploadedFile } from "@/lib/files";

/**
 * The only two ways stock changes today: a delivery arrives, and units are
 * marked processed. Each writes movements and nothing else; stock on hand is
 * their sum. Sales and returns will be two more functions like these.
 */

type Warehouse = { id: number; number: number; archived_at: Date | null };

async function lockWarehouse(tx: Tx, number: number): Promise<Warehouse | null> {
  const [w] = await tx<Warehouse[]>`
    SELECT id, number, archived_at FROM warehouses WHERE number = ${number} FOR SHARE
  `;
  return w ?? null;
}

export async function receiveDelivery(form: FormData): Promise<void> {
  const user = await requireUser();
  const number = Number(form.get("warehouse"));
  const back = `/warehouses/${number}/deliveries/new`;
  const fail = (msg: string): never => redirect(back + "?error=" + encodeURIComponent(msg));

  const receivedOn = String(form.get("received_on") ?? "");
  const reference = String(form.get("reference") ?? "").trim();
  const supplier = String(form.get("supplier") ?? "").trim();
  const note = String(form.get("note") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(receivedOn)) fail("Pick the date it arrived.");
  if (form.get("file_pending")) fail("Wait for the file to finish uploading, then save.");

  // Lines arrive as parallel lists: sku[], qty[], processed[].
  const skus = form.getAll("sku").map((v) => String(v).trim());
  const qtys = form.getAll("qty").map((v) => String(v).trim());
  const processed = form.getAll("processed").map((v) => String(v) === "1");
  const lines: { sku: string; qty: number; processed: boolean }[] = [];
  for (let i = 0; i < skus.length; i++) {
    if (!skus[i] && !qtys[i]) continue; // an empty row left on the form
    const qty = Number(qtys[i]);
    if (!skus[i]) fail(`Line ${i + 1}: pick a product.`);
    if (!Number.isInteger(qty) || qty <= 0) fail(`Line ${i + 1}: enter a whole number of units.`);
    lines.push({ sku: skus[i], qty, processed: processed[i] ?? false });
  }
  if (!lines.length) fail("Add at least one product and quantity.");

  const sql = await db();
  let deliveryId = 0;
  let units = 0;
  let problem: string | null = null;
  try {
    await sql.begin(async (tx) => {
      const w = await lockWarehouse(tx, number);
      if (!w) throw new Error("That warehouse does not exist.");
      if (w.archived_at) throw new Error("That warehouse is archived. Restore it first.");

      const [d] = await tx<{ id: number }[]>`
        INSERT INTO deliveries (warehouse_id, received_on, reference, supplier, note, created_by)
        VALUES (${w.id}, ${receivedOn}, ${reference}, ${supplier}, ${note}, ${user.id})
        RETURNING id
      `;
      deliveryId = d.id;

      const received: { sku: string; qty: number; state: string }[] = [];
      for (const [i, line] of lines.entries()) {
        // The picker fills in "SKU · name"; the SKU is everything before the dot.
        const code = line.sku.split(" · ")[0].trim();
        const [p] = await tx<{ id: number; sku: string }[]>`
          SELECT id, sku FROM products WHERE upper(sku) = upper(${code}) AND archived_at IS NULL
        `;
        if (!p) throw new Error(`Line ${i + 1}: no product with the SKU ${code}.`);
        const state = line.processed ? "processed" : "unprocessed";
        await tx`
          INSERT INTO movements (event_id, warehouse_id, product_id, qty, state, kind, delivery_id, created_by)
          VALUES (${randomUUID()}, ${w.id}, ${p.id}, ${line.qty}, ${state}, 'received', ${d.id}, ${user.id})
        `;
        received.push({ sku: p.sku, qty: line.qty, state });
        units += line.qty;
      }

      await attachUploadedFile(tx, form, { type: "delivery", id: d.id }, user.id);
      await logActivity(tx, {
        userId: user.id,
        entity: "delivery",
        entityId: d.id,
        action: "created",
        after: { warehouse: w.number, received_on: receivedOn, reference, supplier, note, lines: received },
      });
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) fail(problem);

  revalidatePath(`/warehouses/${number}`);
  redirect(`/deliveries/${deliveryId}?received=${units}`);
}

export async function markProcessed(form: FormData): Promise<void> {
  const user = await requireUser();
  const number = Number(form.get("warehouse"));
  const productId = Number(form.get("product"));
  const qty = Number(form.get("qty"));
  const back = `/warehouses/${number}/process?product=${productId}`;
  if (!Number.isInteger(qty) || qty <= 0) redirect(back + "&error=" + encodeURIComponent("Enter a whole number of units."));

  const sql = await db();
  let problem: string | null = null;
  try {
    await sql.begin(async (tx) => {
      const w = await lockWarehouse(tx, number);
      if (!w) throw new Error("That warehouse does not exist.");
      /* One processing at a time per product and warehouse, so two people
         cannot both process the last 10 units and leave the pile at -10. */
      await tx`SELECT pg_advisory_xact_lock(hashtext(${`process:${w.id}:${productId}`}))`;
      const available = await unprocessedCount(tx, w.id, productId);
      if (qty > available) throw new Error(`Only ${available} units are unprocessed.`);
      const event = randomUUID();
      await tx`
        INSERT INTO movements (event_id, warehouse_id, product_id, qty, state, kind, created_by) VALUES
          (${event}, ${w.id}, ${productId}, ${-qty}, 'unprocessed', 'processed', ${user.id}),
          (${event}, ${w.id}, ${productId}, ${qty},  'processed',   'processed', ${user.id})
      `;
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) redirect(back + "&error=" + encodeURIComponent(problem));

  revalidatePath(`/warehouses/${number}`);
  redirect(`/warehouses/${number}?processed=${qty}`);
}
