import { createHash } from "crypto";
import { db } from "@/lib/db";
import { pushKeyProblem } from "@/lib/push-key";
import { importSalesReport } from "@/lib/sales-import";
import { newStoragePath, putStoredFile } from "@/lib/storage";

export const maxDuration = 60;

/** Vercel caps a request body at 4.5MB; a SKU report PDF is far smaller. */
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * POST /api/push/sales-reports: the seller's software sends the same
 * "SALES SETTLEMENT" PDF a person would upload on a warehouse page, as
 * multipart form data: `file` (the PDF) and `warehouse` (its number). Key
 * required (see push-key.ts).
 *
 * It takes exactly the upload's path (importSalesReport): read, checked
 * against its own totals, saved as a draft. Nothing changes stock until
 * someone matches products and confirms it on the Sales page.
 *
 * Sending the same PDF twice does not make a second draft: the open draft (or
 * the confirmed report) is returned with duplicate: true.
 */
export async function POST(req: Request): Promise<Response> {
  const problem = pushKeyProblem(req);
  if (problem) return Response.json({ error: problem }, { status: 401 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "Send the report as multipart form data." }, { status: 400 });
  }
  const file = form.get("file");
  const warehouseNumber = Number(form.get("warehouse"));
  if (!(file instanceof File)) return Response.json({ error: "Attach the report PDF as `file`." }, { status: 400 });
  if (!Number.isInteger(warehouseNumber) || warehouseNumber < 1) {
    return Response.json({ error: "Say which warehouse, by number." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) return Response.json({ error: "That PDF is too large." }, { status: 413 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    return Response.json({ error: "That file is not a PDF." }, { status: 400 });
  }

  const sql = await db();
  const sha = createHash("sha256").update(bytes).digest("hex");
  const [open] = await sql<{ id: number; status: string }[]>`
    SELECT id, status FROM sales_reports
    WHERE file_sha256 = ${sha} AND status IN ('draft', 'confirmed')
    ORDER BY (status = 'confirmed') DESC, id DESC LIMIT 1
  `;
  if (open) return Response.json(reply(req, open.id, open.status, true));

  const name = file.name || "sales-report.pdf";
  const path = newStoragePath(name);

  // The push comes from the seller; parties() fills the supplier side.
  const [seller] = await sql<{ id: number }[]>`
    SELECT id FROM companies WHERE role = 'seller' AND archived_at IS NULL ORDER BY id LIMIT 1
  `;
  const result = await importSalesReport(sql, {
    warehouseNumber,
    file: { path, name, size: bytes.length, type: "application/pdf" },
    userId: null,
    companyId: seller?.id ?? null,
    note: { via: "push" },
    bytes,
    // Saved only once the report has passed every check, so a refused push stores nothing.
    beforeSave: () => putStoredFile(path, bytes, "application/pdf"),
  });
  if (result.ok) {
    const [r] = await sql<{ checks_passed: boolean }[]>`SELECT checks_passed FROM sales_reports WHERE id = ${result.reportId}`;
    return Response.json({ ...reply(req, result.reportId, "draft", false), checksPassed: r.checks_passed }, { status: 201 });
  }
  if (result.reason === "already_confirmed") return Response.json(reply(req, result.reportId, "confirmed", true));
  return Response.json({ error: result.error }, { status: 422 });
}

function reply(req: Request, reportId: number, status: string, duplicate: boolean) {
  return { reportId, status, duplicate, url: new URL(`/sales/${reportId}`, req.url).toString() };
}
