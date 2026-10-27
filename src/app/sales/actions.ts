"use server";

import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireEditor } from "@/lib/auth";
import { db, logActivity, type Tx } from "@/lib/db";
import { fileExists, readStoredFile } from "@/lib/storage";
import { readSalesReport } from "@/lib/reports";
import { listingKey } from "@/lib/reports/listing-key";
import { failedChecks } from "@/lib/reports/checks";
import { importSalesReport } from "@/lib/sales-import";
import { duplicateLines } from "@/lib/sales";
import { parties } from "@/lib/companies";

/**
 * A sales report goes: upload (read and checked, saved as a draft) → match
 * listing names to products → confirm (units come off the warehouse) or
 * discard. Nothing changes stock until confirm.
 */

export async function uploadSalesReport(form: FormData): Promise<void> {
  const user = await requireEditor();
  const number = Number(form.get("warehouse"));
  const back = `/warehouses/${number}`;
  const fail = (msg: string): never => redirect(back + "?error=" + encodeURIComponent(msg));
  if (form.get("file_pending")) fail("Wait for the file to finish uploading.");
  const storagePath = String(form.get("file_path") ?? "");
  if (!storagePath) fail("Choose the report PDF.");
  // A path typed into a form is not trusted: it must be an upload that arrived.
  if (!storagePath.startsWith("uploads/") || storagePath.includes("..")) fail("That file could not be read.");
  if (!(await fileExists(storagePath))) fail("The file did not finish uploading.");

  const result = await importSalesReport(await db(), {
    warehouseNumber: number,
    file: {
      path: storagePath,
      name: String(form.get("file_name") ?? "file"),
      size: Number(form.get("file_size") ?? 0) || 0,
      type: String(form.get("file_type") ?? ""),
    },
    userId: user.id,
    companyId: user.company_id,
  });
  if (result.ok) redirect(`/sales/${result.reportId}`);
  if (result.reason === "already_confirmed") redirect(`/sales/${result.reportId}?error=` + encodeURIComponent(result.error));
  fail(result.error);
}

/**
 * Link one listing name on a draft report to a product, and remember it for
 * every future report. A product counted by the piece takes the bundle size
 * typed on this report, else 0 (not entered yet): a size is never carried over
 * from an earlier sale, since every sale of pods can be a different bundle,
 * and confirm refuses a 0. Anything else is always 1.
 */
async function applyMatch(tx: Tx, userId: number, reportId: number, key: string, productId: number, typed: number | null): Promise<void> {
  const [p] = await tx<{ id: number; piece_name: string | null; pack_size: number | null }[]>`
    SELECT id, piece_name, pack_size FROM products WHERE id = ${productId} AND archived_at IS NULL
  `;
  if (!p) throw new Error("One of the chosen products no longer exists.");
  const [example] = await tx<{ listing_name: string }[]>`
    SELECT listing_name FROM sale_lines WHERE report_id = ${reportId} AND listing_key = ${key}
    ORDER BY length(listing_name) DESC LIMIT 1
  `;
  if (!example) return;
  const [before] = await tx<{ product_id: number; pieces_per_sale: number }[]>`
    SELECT product_id, pieces_per_sale FROM listing_names WHERE key = ${key}
  `;
  const pieces = !p.piece_name ? 1 : (typed ?? 0);
  // The name remembers its product. Its last size is kept for the record only.
  const remembered = pieces >= 1 ? pieces : (before?.pieces_per_sale ?? 1);
  if (!before) {
    await tx`INSERT INTO listing_names (key, example, product_id, pieces_per_sale, created_by, updated_by)
             VALUES (${key}, ${example.listing_name}, ${productId}, ${remembered}, ${userId}, ${userId})`;
    await logActivity(tx, { userId, entity: "listing_name", entityId: null, action: "matched",
      after: { name: example.listing_name, product_id: productId, pieces_per_sale: remembered } });
  } else if (before.product_id !== productId || before.pieces_per_sale !== remembered) {
    await tx`UPDATE listing_names SET product_id = ${productId}, pieces_per_sale = ${remembered},
             updated_at = now(), updated_by = ${userId}
             WHERE key = ${key}`;
    await logActivity(tx, { userId, entity: "listing_name", entityId: null, action: "rematched",
      before: { name: example.listing_name, product_id: before.product_id, pieces_per_sale: before.pieces_per_sale },
      after: { name: example.listing_name, product_id: productId, pieces_per_sale: remembered } });
  }
  await tx`UPDATE sale_lines SET product_id = ${productId}, pieces_per_sale = ${pieces}
           WHERE report_id = ${reportId} AND listing_key = ${key}`;
}

/**
 * The same as saving the products form, for one name, without leaving the
 * page: the picker and the bundle-size box call this and the page refreshes
 * in place, so linking a row does not reload the page or move it.
 */
export async function matchListing(
  reportId: number,
  key: string,
  productId: number,
  pieces: number | null = null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireEditor();
  if (!Number.isInteger(reportId) || !Number.isInteger(productId) || !key) return { ok: false, error: "Nothing to save." };
  if (pieces !== null && (!Number.isInteger(pieces) || pieces < 1)) return { ok: false, error: "A bundle holds at least 1." };
  try {
    const sql = await db();
    await sql.begin(async (tx) => {
      const [r] = await tx<{ status: string }[]>`SELECT status FROM sales_reports WHERE id = ${reportId} FOR UPDATE`;
      if (!r || r.status !== "draft") throw new Error("This report is no longer a draft.");
      await applyMatch(tx, user.id, reportId, key, productId, pieces);
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message || "Could not save." };
  }
  return { ok: true };
}

/**
 * Save which product each listing name is, and for a product counted by the
 * piece, how many pieces one sale takes. Remembered for every future report.
 */
export async function saveMatches(form: FormData): Promise<void> {
  const user = await requireEditor();
  const reportId = Number(form.get("report"));
  const back = `/sales/${reportId}`;
  const sql = await db();
  let problem: string | null = null;
  try {
    await sql.begin(async (tx) => {
      const [r] = await tx<{ status: string }[]>`SELECT status FROM sales_reports WHERE id = ${reportId} FOR UPDATE`;
      if (!r || r.status !== "draft") throw new Error("This report is no longer a draft.");
      for (let i = 0; form.has(`key_${i}`); i++) {
        const productId = Number(form.get(`product_${i}`)) || null;
        if (!productId) continue;
        const typed = Number(form.get(`pieces_${i}`));
        await applyMatch(tx, user.id, reportId, String(form.get(`key_${i}`)), productId, Number.isInteger(typed) && typed >= 1 ? typed : null);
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
  const user = await requireEditor();
  const reportId = Number(form.get("report"));
  const back = `/sales/${reportId}`;
  const sql = await db();
  let problem: string | null = null;
  let warehouseNumber = 0;
  let overridden: string[] = [];
  try {
    await sql.begin(async (tx) => {
      const [r] = await tx<{ status: string; checks_passed: boolean; warehouse_id: number; report_date: Date | null; number: number;
                             seller_company_id: number | null; supplier_company_id: number | null;
                             checks: { label: string; ok: boolean; detail?: string }[] | null }[]>`
        SELECT r.status, r.checks_passed, r.warehouse_id, r.report_date, w.number, r.seller_company_id, r.supplier_company_id,
               r.parsed->'checks' AS checks
        FROM sales_reports r JOIN warehouses w ON w.id = r.warehouse_id
        WHERE r.id = ${reportId} FOR UPDATE OF r
      `;
      if (!r || r.status !== "draft") throw new Error("This report is no longer a draft.");
      // A report whose own totals do not add up may still be counted, line by
      // line, once someone says so. One that is missing sales may not.
      const failed = r.checks_passed ? { blocking: [], overridable: [] } : failedChecks(r.checks);
      if (!r.checks_passed && (failed.blocking.length || !failed.overridable.length)) {
        throw new Error("Some sales in this file could not be read, so it cannot be counted.");
      }
      if (failed.overridable.length && form.get("count_anyway") !== "1") {
        throw new Error("Tick the box to count this report even though its totals do not add up.");
      }
      overridden = failed.overridable.map((c) => c.label);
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
      const [noSize] = await tx<{ n: number }[]>`
        SELECT count(*)::int AS n FROM sale_lines l JOIN products p ON p.id = l.product_id
        WHERE l.report_id = ${reportId} AND p.piece_name IS NOT NULL AND l.pieces_per_sale < 1
      `;
      if (noSize.n) throw new Error("Enter the bundle size on every bundle line first.");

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
        after: { seller, seller_company_id: sellerId, supplier_company_id: supplierId, lines_counted: counted.length, duplicates: dupes.size, products: perProduct,
                 ...(overridden.length ? { counted_despite_failed_checks: overridden } : {}) } });
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) redirect(back + "?error=" + encodeURIComponent(problem));
  revalidatePath(`/warehouses/${warehouseNumber}`);
  redirect(back + "?confirmed=1");
}

/**
 * Read a draft's own PDF again with the current reader, for a draft read before
 * a reader fix. The products picked and the bundle sizes typed are kept, by
 * listing name; a name the new reading adds is matched as an upload would match
 * it. Only a draft, and only the same file: nothing counted changes.
 */
export async function rereadReport(form: FormData): Promise<void> {
  const user = await requireEditor();
  const reportId = Number(form.get("report"));
  const back = `/sales/${reportId}`;
  const sql = await db();
  let problem: string | null = null;
  try {
    const [f] = await sql<{ storage_path: string; filename: string }[]>`
      SELECT f.storage_path, f.filename FROM files f
      WHERE f.owner_type = 'sales_report' AND f.owner_id = ${reportId} AND f.archived_at IS NULL
      ORDER BY f.id LIMIT 1
    `;
    if (!f) throw new Error("This report has no PDF to read again.");
    const bytes = await readStoredFile(f.storage_path);
    // The reader takes ownership of the buffer it is given, so it gets a copy.
    const parsed = await readSalesReport(bytes.slice(), f.filename);
    const h = parsed.header;
    await sql.begin(async (tx) => {
      const [r] = await tx<{ status: string; checks_passed: boolean; format_version: number }[]>`
        SELECT status, checks_passed, format_version FROM sales_reports WHERE id = ${reportId} FOR UPDATE
      `;
      if (!r || r.status !== "draft") throw new Error("Only a draft can be read again.");
      const kept = await tx<{ listing_key: string; product_id: number | null; pieces_per_sale: number }[]>`
        SELECT DISTINCT ON (listing_key) listing_key, product_id, pieces_per_sale
        FROM sale_lines WHERE report_id = ${reportId} ORDER BY listing_key, product_id NULLS LAST
      `;
      const keep = new Map(kept.map((k) => [k.listing_key, k]));
      await tx`
        UPDATE sales_reports SET format = ${parsed.format}, format_version = ${parsed.formatVersion},
          report_date = ${h.reportDate}, report_label = ${h.reportLabel}, split_pct = ${h.splitPct},
          gross_cents = ${h.grossCents}, units = ${h.units}, orders = ${h.orders},
          supplier_payout_cents = ${h.supplierPayoutCents}, seller_share_cents = ${h.sellerShareCents},
          generated_on = ${h.generatedOn}, checks_passed = ${parsed.allChecksPass}, parsed = ${tx.json(parsed as never)}
        WHERE id = ${reportId}
      `;
      await tx`DELETE FROM sale_lines WHERE report_id = ${reportId}`;
      for (const l of parsed.lines) {
        const key = listingKey(l.listingNameFull);
        const k = keep.get(key);
        await tx`
          INSERT INTO sale_lines (report_id, line_no, sold_on, order_id, order_id_truncated, channel, channel_source,
            listing_name, listing_key, qty, unit_price_cents, gross_cents, supplier_share_cents, seller_share_cents,
            product_id, pieces_per_sale)
          VALUES (${reportId}, ${l.lineNo}, ${l.soldOn}, ${l.orderId}, ${l.orderIdTruncated}, ${l.channel}, ${l.channelSource},
            ${l.listingName}, ${key}, ${l.qty}, ${l.unitPriceCents}, ${l.grossCents}, ${l.supplierCents}, ${l.sellerCents},
            ${k ? tx`${k.product_id}` : tx`(SELECT product_id FROM listing_names WHERE key = ${key})`},
            ${k ? tx`${k.pieces_per_sale}` : tx`CASE WHEN (SELECT p.piece_name FROM listing_names n JOIN products p ON p.id = n.product_id WHERE n.key = ${key}) IS NOT NULL THEN 0 ELSE 1 END`})
        `;
      }
      await logActivity(tx, { userId: user.id, entity: "sales_report", entityId: reportId, action: "reread",
        before: { checks_passed: r.checks_passed, format_version: r.format_version },
        after: { checks_passed: parsed.allChecksPass, format_version: parsed.formatVersion, lines: parsed.lines.length } });
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) redirect(back + "?error=" + encodeURIComponent(problem));
  redirect(back + "?reread=1");
}

/** Throw a draft away. It is kept, marked discarded, and never counts. */
export async function discardReport(form: FormData): Promise<void> {
  const user = await requireEditor();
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
