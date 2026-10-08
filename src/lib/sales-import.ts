import { createHash } from "crypto";
import type { Sql } from "./db";
import { logActivity } from "./db";
import { attachStoredFile } from "./files";
import { readStoredFile } from "./storage";
import { readSalesReport, UnknownReport, type ParsedReport } from "./reports";
import { listingKey } from "./reports/listing-key";
import { parties } from "./companies";

/**
 * Read a sales report that is already in storage and save it as a draft on a
 * warehouse. The one path every report takes in: a person uploading on the
 * warehouse page (uploadSalesReport) and the seller's software pushing one
 * (/api/push/sales-reports). Nothing changes stock here; that waits for
 * confirm.
 */

export type ImportFile = { path: string; name: string; size: number; type: string };

export type ImportResult =
  | { ok: true; reportId: number }
  /** The same file was already confirmed; this is that report. */
  | { ok: false; reason: "already_confirmed"; reportId: number; error: string }
  | { ok: false; reason: "refused"; error: string };

export async function importSalesReport(
  sql: Sql,
  input: {
    warehouseNumber: number;
    file: ImportFile;
    /** Who did it. Null for a push from the seller's software. */
    userId: number | null;
    /** The company of whoever did it; it fills its own side (seller or supplier). */
    companyId: number | null;
    /** Recorded in the activity log, e.g. { via: "push" }. */
    note?: Record<string, unknown>;
    /** The file's bytes when the caller already holds them; read from storage otherwise. */
    bytes?: Uint8Array;
    /** Runs once every check has passed, before the draft is written: a push saves its file here, so a refused one leaves nothing behind. */
    beforeSave?: () => Promise<void>;
  },
): Promise<ImportResult> {
  const refuse = (error: string): ImportResult => ({ ok: false, reason: "refused", error });

  const [w] = await sql<{ id: number; archived_at: Date | null }[]>`
    SELECT id, archived_at FROM warehouses WHERE number = ${input.warehouseNumber}
  `;
  if (!w) return refuse("That warehouse does not exist.");
  if (w.archived_at) return refuse("That warehouse is archived.");

  let parsed: ParsedReport;
  let sha: string;
  try {
    const bytes = input.bytes ?? (await readStoredFile(input.file.path));
    sha = createHash("sha256").update(bytes).digest("hex");
    // The PDF reader takes ownership of (detaches) the buffer it is given, so it gets a copy.
    parsed = await readSalesReport(bytes.slice(), input.file.name);
  } catch (e) {
    return refuse(e instanceof UnknownReport ? e.message : "That file could not be read.");
  }

  const [already] = await sql<{ id: number }[]>`
    SELECT id FROM sales_reports WHERE file_sha256 = ${sha} AND status = 'confirmed' LIMIT 1
  `;
  if (already) {
    return {
      ok: false,
      reason: "already_confirmed",
      reportId: already.id,
      error: "This exact file was already imported. This is that report.",
    };
  }

  await input.beforeSave?.();
  const h = parsed.header;
  // Who sold and who supplied follows from the companies, never from a pick.
  const who = await parties(sql, input.companyId);
  const reportId = await sql.begin(async (tx) => {
    const [r] = await tx<{ id: number }[]>`
      INSERT INTO sales_reports (warehouse_id, status, format, format_version, report_date, report_label,
        supplier_name, seller_name, seller_company_id, supplier_company_id, split_pct, gross_cents, units, orders,
        supplier_payout_cents, seller_share_cents, generated_on, checks_passed, file_sha256, parsed, created_by)
      VALUES (${w.id}, 'draft', ${parsed.format}, ${parsed.formatVersion}, ${h.reportDate}, ${h.reportLabel},
        ${h.supplierName}, ${who.seller?.name ?? ""}, ${who.seller?.id ?? null}, ${who.supplier?.id ?? null},
        ${h.splitPct}, ${h.grossCents}, ${h.units}, ${h.orders}, ${h.supplierPayoutCents}, ${h.sellerShareCents}, ${h.generatedOn}, ${parsed.allChecksPass}, ${sha},
        ${tx.json(parsed as never)}, ${input.userId})
      RETURNING id
    `;
    for (const l of parsed.lines) {
      const key = listingKey(l.listingNameFull);
      await tx`
        INSERT INTO sale_lines (report_id, line_no, sold_on, order_id, order_id_truncated, channel, channel_source,
          listing_name, listing_key, qty, unit_price_cents, gross_cents, supplier_share_cents, seller_share_cents,
          product_id, pieces_per_sale)
        VALUES (${r.id}, ${l.lineNo}, ${l.soldOn}, ${l.orderId}, ${l.orderIdTruncated}, ${l.channel}, ${l.channelSource},
          ${l.listingName}, ${key}, ${l.qty}, ${l.unitPriceCents}, ${l.grossCents}, ${l.supplierCents}, ${l.sellerCents},
          (SELECT product_id FROM listing_names WHERE key = ${key}),
          -- A bundle's size is typed on every report (0 until then); a single item is 1.
          CASE WHEN (SELECT p.piece_name FROM listing_names n JOIN products p ON p.id = n.product_id WHERE n.key = ${key}) IS NOT NULL
               THEN 0 ELSE 1 END)
      `;
    }
    await attachStoredFile(tx, input.file, { type: "sales_report", id: r.id }, input.userId);
    await logActivity(tx, {
      userId: input.userId,
      entity: "sales_report",
      entityId: r.id,
      action: "uploaded",
      after: {
        warehouse: input.warehouseNumber,
        report: h.reportLabel,
        checks_passed: parsed.allChecksPass,
        ...input.note,
      },
    });
    return r.id;
  });
  return { ok: true, reportId };
}
