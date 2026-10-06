"use server";

import { createHash, randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db, logActivity } from "@/lib/db";
import { attachUploadedFile } from "@/lib/files";
import { readStoredFile } from "@/lib/storage";
import { readSalesReport, UnknownReport, type ParsedReport } from "@/lib/reports";
import { listingKey } from "@/lib/reports/listing-key";
import { duplicateLines, piecesFromName } from "@/lib/sales";
import { parties } from "@/lib/companies";

/**
 * A sales report goes: upload (read and checked, saved as a draft) → match
 * listing names to products → confirm (units come off the warehouse) or
 * discard. Nothing changes stock until confirm.
 */

export async function uploadSalesReport(form: FormData): Promise<void> {
  const user = await requireUser();
  const number = Number(form.get("warehouse"));
  const back = `/warehouses/${number}`;
  const fail = (msg: string): never => redirect(back + "?error=" + encodeURIComponent(msg));
  if (form.get("file_pending")) fail("Wait for the file to finish uploading.");
  const storagePath = String(form.get("file_path") ?? "");
  if (!storagePath) fail("Choose the report PDF.");

  const sql = await db();
  const [w] = await sql<{ id: number; archived_at: Date | null }[]>`
    SELECT id, archived_at FROM warehouses WHERE number = ${number}
  `;
  if (!w) fail("That warehouse does not exist.");
  if (w.archived_at) fail("That warehouse is archived.");

  let parsed: ParsedReport | null = null;
  let sha = "";
  try {
    const bytes = await readStoredFile(storagePath);
    sha = createHash("sha256").update(bytes).digest("hex");
    parsed = await readSalesReport(bytes, String(form.get("file_name") ?? ""));
  } catch (e) {
    fail(e instanceof UnknownReport ? e.message : "That file could not be read.");
  }

  const [already] = await sql<{ id: number }[]>`
    SELECT id FROM sales_reports WHERE file_sha256 = ${sha} AND status = 'confirmed' LIMIT 1
  `;
  if (already) redirect(`/sales/${already.id}?error=` + encodeURIComponent("This exact file was already imported. This is that report."));

  if (!parsed) fail("That file could not be read.");
  const h = parsed!.header;
  // Who sold and who supplied follows from the companies, never from a pick.
  const who = await parties(sql, user.company_id);
  const reportId = await sql.begin(async (tx) => {
    const [r] = await tx<{ id: number }[]>`
      INSERT INTO sales_reports (warehouse_id, status, format, format_version, report_date, report_label,
        supplier_name, seller_name, seller_company_id, supplier_company_id, split_pct, gross_cents, units, orders,
        supplier_payout_cents, seller_share_cents, generated_on, checks_passed, file_sha256, parsed, created_by)
      VALUES (${w.id}, 'draft', ${parsed!.format}, ${parsed!.formatVersion}, ${h.reportDate}, ${h.reportLabel},
        ${h.supplierName}, ${who.seller?.name ?? ""}, ${who.seller?.id ?? null}, ${who.supplier?.id ?? null},
        ${h.splitPct}, ${h.grossCents}, ${h.units}, ${h.orders}, ${h.supplierPayoutCents}, ${h.sellerShareCents}, ${h.generatedOn}, ${parsed!.allChecksPass}, ${sha},
        ${tx.json(parsed as never)}, ${user.id})
      RETURNING id
    `;
    for (const l of parsed!.lines) {
      const key = listingKey(l.listingNameFull);
      await tx`
        INSERT INTO sale_lines (report_id, line_no, sold_on, order_id, order_id_truncated, channel, channel_source,
          listing_name, listing_key, qty, unit_price_cents, gross_cents, supplier_share_cents, seller_share_cents,
          product_id, pieces_per_sale)
        VALUES (${r.id}, ${l.lineNo}, ${l.soldOn}, ${l.orderId}, ${l.orderIdTruncated}, ${l.channel}, ${l.channelSource},
          ${l.listingName}, ${key}, ${l.qty}, ${l.unitPriceCents}, ${l.grossCents}, ${l.supplierCents}, ${l.sellerCents},
          (SELECT product_id FROM listing_names WHERE key = ${key}),
          coalesce((SELECT pieces_per_sale FROM listing_names WHERE key = ${key}), 1))
      `;
    }
    await attachUploadedFile(tx, form, { type: "sales_report", id: r.id }, user.id);
    await logActivity(tx, {
      userId: user.id,
      entity: "sales_report",
      entityId: r.id,
      action: "uploaded",
      after: { warehouse: number, report: h.reportLabel, checks_passed: parsed!.allChecksPass },
    });
    return r.id;
  });
  redirect(`/sales/${reportId}`);
}

/**
 * Save which product each listing name is, and for a product counted by the
 * piece, how many pieces one sale takes. Remembered for every future report.
 */
export async function saveMatches(form: FormData): Promise<void> {
  const user = await requireUser();
  const reportId = Number(form.get("report"));
  const back = `/sales/${reportId}`;
  const sql = await db();
  let problem: string | null = null;
  try {
    await sql.begin(async (tx) => {
      const [r] = await tx<{ status: string }[]>`SELECT status FROM sales_reports WHERE id = ${reportId} FOR UPDATE`;
      if (!r || r.status !== "draft") throw new Error("This report is no longer a draft.");
      for (let i = 0; form.has(`key_${i}`); i++) {
        const key = String(form.get(`key_${i}`));
        const productId = Number(form.get(`product_${i}`)) || null;
        if (!productId) continue;
        const [p] = await tx<{ id: number; piece_name: string | null; pack_size: number | null }[]>`
          SELECT id, piece_name, pack_size FROM products WHERE id = ${productId} AND archived_at IS NULL
        `;
        if (!p) throw new Error("One of the chosen products no longer exists.");
        const [example] = await tx<{ listing_name: string }[]>`
          SELECT listing_name FROM sale_lines WHERE report_id = ${reportId} AND listing_key = ${key}
          ORDER BY length(listing_name) DESC LIMIT 1
        `;
        if (!example) continue;
        const [before] = await tx<{ product_id: number; pieces_per_sale: number }[]>`
          SELECT product_id, pieces_per_sale FROM listing_names WHERE key = ${key}
        `;
        /* Pieces per sale, only for a product set up as a bundle (counted by
           the piece): what was typed; else what this name already had for this
           product; else what the name says ("10 pack"); else its pack size.
           Anything else is always 1. */
        const typed = Number(form.get(`pieces_${i}`));
        const pieces = !p.piece_name
          ? 1
          : Number.isInteger(typed) && typed >= 1
            ? typed
            : before?.product_id === productId
              ? before.pieces_per_sale
              : (piecesFromName(example.listing_name) ?? p.pack_size ?? 1);
        if (!before) {
          await tx`INSERT INTO listing_names (key, example, product_id, pieces_per_sale, created_by, updated_by)
                   VALUES (${key}, ${example.listing_name}, ${productId}, ${pieces}, ${user.id}, ${user.id})`;
          await logActivity(tx, { userId: user.id, entity: "listing_name", entityId: null, action: "matched",
            after: { name: example.listing_name, product_id: productId, pieces_per_sale: pieces } });
        } else if (before.product_id !== productId || before.pieces_per_sale !== pieces) {
          await tx`UPDATE listing_names SET product_id = ${productId}, pieces_per_sale = ${pieces},
                   updated_at = now(), updated_by = ${user.id}
                   WHERE key = ${key}`;
          await logActivity(tx, { userId: user.id, entity: "listing_name", entityId: null, action: "rematched",
            before: { name: example.listing_name, product_id: before.product_id, pieces_per_sale: before.pieces_per_sale },
            after: { name: example.listing_name, product_id: productId, pieces_per_sale: pieces } });
        }
        await tx`UPDATE sale_lines SET product_id = ${productId}, pieces_per_sale = ${pieces}
                 WHERE report_id = ${reportId} AND listing_key = ${key}`;
      }
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) redirect(back + "?error=" + encodeURIComponent(problem));
  redirect(back + "?matched=1#products");
}

/** Count the sales: each product's units come off the warehouse's processed pile. */
export async function confirmReport(form: FormData): Promise<void> {
  const user = await requireUser();
  const reportId = Number(form.get("report"));
  const back = `/sales/${reportId}`;
  const sql = await db();
  let problem: string | null = null;
  let warehouseNumber = 0;
  try {
    await sql.begin(async (tx) => {
      const [r] = await tx<{ status: string; checks_passed: boolean; warehouse_id: number; report_date: Date | null; number: number;
                             seller_company_id: number | null; supplier_company_id: number | null }[]>`
        SELECT r.status, r.checks_passed, r.warehouse_id, r.report_date, w.number, r.seller_company_id, r.supplier_company_id
        FROM sales_reports r JOIN warehouses w ON w.id = r.warehouse_id
        WHERE r.id = ${reportId} FOR UPDATE OF r
      `;
      if (!r || r.status !== "draft") throw new Error("This report is no longer a draft.");
      if (!r.checks_passed) throw new Error("This report did not pass its checks, so it cannot be counted.");
      warehouseNumber = r.number;
      // Filled at upload; if a role was set on People since, it is filled now.
      const who = await parties(tx, user.company_id);
      const sellerId = r.seller_company_id ?? who.seller?.id ?? null;
      const supplierId = r.supplier_company_id ?? who.supplier?.id ?? null;
      if (!sellerId || !supplierId) throw new Error("Set which company supplies and which sells, on People, first.");
      const [{ name: seller }] = await tx<{ name: string }[]>`SELECT name FROM companies WHERE id = ${sellerId}`;
      const [unmatched] = await tx<{ n: number }[]>`
        SELECT count(*)::int AS n FROM sale_lines WHERE report_id = ${reportId} AND product_id IS NULL
      `;
      if (unmatched.n) throw new Error("Pick a product for every name first.");

      // Orders counted before, in an earlier report, are not counted again.
      await tx`SELECT pg_advisory_xact_lock(4242002)`;
      const dupes = await duplicateLines(tx, reportId);
      for (const lineId of dupes.keys()) await tx`UPDATE sale_lines SET status = 'duplicate' WHERE id = ${lineId}`;
      const counted = await tx`
        UPDATE sale_lines SET status = 'sold' WHERE report_id = ${reportId} AND status = 'pending' RETURNING id
      `;
      if (!counted.length) throw new Error("Every order in this report was already counted in an earlier report.");

      // Dated on the report's day, at noon New York time, so history reads in order.
      const at = r.report_date
        ? new Date(new Date(r.report_date).toISOString().slice(0, 10) + "T12:00:00-04:00")
        : new Date();
      const perProduct = await tx<{ product_id: number; qty: number }[]>`
        SELECT product_id, sum(qty * pieces_per_sale)::int AS qty FROM sale_lines
        WHERE report_id = ${reportId} AND status = 'sold' GROUP BY product_id
      `;
      for (const p of perProduct) {
        await tx`
          INSERT INTO movements (event_id, warehouse_id, product_id, qty, state, kind, report_id, at, created_by)
          VALUES (${randomUUID()}, ${r.warehouse_id}, ${p.product_id}, ${-p.qty}, 'processed', 'sold', ${reportId}, ${at}, ${user.id})
        `;
      }
      await tx`UPDATE sales_reports SET status = 'confirmed', confirmed_at = now(), confirmed_by = ${user.id},
               seller_name = ${seller}, seller_company_id = ${sellerId}, supplier_company_id = ${supplierId}
               WHERE id = ${reportId}`;
      await logActivity(tx, { userId: user.id, entity: "sales_report", entityId: reportId, action: "confirmed",
        after: { seller, seller_company_id: sellerId, supplier_company_id: supplierId, lines_counted: counted.length, duplicates: dupes.size, products: perProduct } });
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) redirect(back + "?error=" + encodeURIComponent(problem));
  revalidatePath(`/warehouses/${warehouseNumber}`);
  redirect(back + "?confirmed=1");
}

/** Throw a draft away. It is kept, marked discarded, and never counts. */
export async function discardReport(form: FormData): Promise<void> {
  const user = await requireUser();
  const reportId = Number(form.get("report"));
  const sql = await db();
  const number = await sql.begin(async (tx) => {
    const [r] = await tx<{ status: string; number: number }[]>`
      SELECT r.status, w.number FROM sales_reports r JOIN warehouses w ON w.id = r.warehouse_id
      WHERE r.id = ${reportId} FOR UPDATE OF r
    `;
    if (!r) return null;
    if (r.status === "draft") {
      await tx`UPDATE sales_reports SET status = 'discarded', discarded_at = now(), discarded_by = ${user.id}
               WHERE id = ${reportId}`;
      await tx`UPDATE sale_lines SET status = 'skipped' WHERE report_id = ${reportId}`;
      await logActivity(tx, { userId: user.id, entity: "sales_report", entityId: reportId, action: "discarded" });
    }
    return r.number;
  });
  redirect(number ? `/warehouses/${number}` : "/");
}
