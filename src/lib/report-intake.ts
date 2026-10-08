import { createHash } from "crypto";
import type { Sql } from "./db";
import { logActivity } from "./db";
import { attachUploadedFile } from "./files";
import { readStoredFile } from "./storage";
import { readSalesReport, UnknownReport, type ParsedReport } from "./reports";
import { listingKey } from "./reports/listing-key";
import { parties } from "./companies";

export type IntakeResult =
  | { ok: true; id: number; checksPassed: boolean; label: string }
  | { ok: false; error: string; duplicateOf?: number };

/**
 * One way in for a sales report, whoever brings it: a person on "Upload
 * report", or the seller's software through the inbox. The file is already in
 * storage. It is read and checked and saved as a draft; nothing counts until a
 * person confirms it on the report page.
 *
 * `draftsToo`: the inbox refuses a file that is already waiting as a draft, so
 * pressing export twice does not make two drafts. A person uploading by hand
 * may upload a draft's file again.
 */
export async function importSalesReport(
  sql: Sql,
  input: {
    warehouseId: number;
    warehouseNumber: number;
    file: { path: string; name: string; size: number; type: string };
    userId: number | null;
    companyId: number | null;
    via: "upload" | "inbox";
    draftsToo?: boolean;
  },
): Promise<IntakeResult> {
  let parsed: ParsedReport;
  let sha: string;
  try {
    const bytes = await readStoredFile(input.file.path);
    sha = createHash("sha256").update(bytes).digest("hex");
    parsed = await readSalesReport(bytes, input.file.name);
  } catch (e) {
    return { ok: false, error: e instanceof UnknownReport ? e.message : "That file could not be read." };
  }

  const [already] = input.draftsToo
    ? await sql<{ id: number }[]>`
        SELECT id FROM sales_reports WHERE file_sha256 = ${sha} AND status <> 'discarded' ORDER BY id LIMIT 1
      `
    : await sql<{ id: number }[]>`
        SELECT id FROM sales_reports WHERE file_sha256 = ${sha} AND status = 'confirmed' LIMIT 1
      `;
  if (already) return { ok: false, error: "This exact file was already imported. This is that report.", duplicateOf: already.id };

  const h = parsed.header;
  // Who sold and who supplied follows from the companies, never from a pick.
  const who = await parties(sql, input.companyId);
  const form = new FormData();
  form.set("file_path", input.file.path);
  form.set("file_name", input.file.name);
  form.set("file_size", String(input.file.size));
  form.set("file_type", input.file.type);

  const id = await sql.begin(async (tx) => {
    const [r] = await tx<{ id: number }[]>`
      INSERT INTO sales_reports (warehouse_id, status, format, format_version, report_date, report_label,
        supplier_name, seller_name, seller_company_id, supplier_company_id, split_pct, gross_cents, units, orders,
        supplier_payout_cents, seller_share_cents, generated_on, checks_passed, file_sha256, parsed, created_by)
      VALUES (${input.warehouseId}, 'draft', ${parsed.format}, ${parsed.formatVersion}, ${h.reportDate}, ${h.reportLabel},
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
          coalesce((SELECT pieces_per_sale FROM listing_names WHERE key = ${key}), 1))
      `;
    }
    await attachUploadedFile(tx, form, { type: "sales_report", id: r.id }, input.userId as number);
    await logActivity(tx, {
      userId: input.userId,
      entity: "sales_report",
      entityId: r.id,
      action: input.via === "inbox" ? "received" : "uploaded",
      after: { warehouse: input.warehouseNumber, report: h.reportLabel, checks_passed: parsed.allChecksPass, via: input.via },
    });
    return r.id;
  });
  return { ok: true, id, checksPassed: parsed.allChecksPass, label: h.reportLabel };
}
