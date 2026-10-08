import { db } from "@/lib/db";
import { findInboxKey } from "@/lib/inbox";
import { importSalesReport } from "@/lib/report-intake";
import { MAX_UPLOAD_BYTES, newStoragePath, putFile, storageReady } from "@/lib/storage";

export const maxDuration = 60;

/**
 * The report inbox. The seller's software sends a sales report PDF here when
 * the export button is pressed:
 *
 *   POST /api/reports/inbox
 *   Authorization: Bearer <key>
 *   body: the PDF (Content-Type: application/pdf, file name in X-Filename),
 *         or multipart/form-data with the PDF in a field named "file"
 *
 * The report is read and checked like an upload and waits as a draft on the
 * key's warehouse until a person confirms it. GET with the same header checks
 * the key without sending anything.
 */

function reply(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status });
}

function keyFrom(req: Request): string {
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  return (m?.[1] ?? req.headers.get("x-api-key") ?? "").trim();
}

export async function GET(req: Request): Promise<Response> {
  const sql = await db();
  const key = await findInboxKey(sql, keyFrom(req));
  if (!key) return reply(401, { ok: false, error: "That key is not valid or has been turned off." });
  return reply(200, { ok: true, warehouse: key.warehouse_number, message: `Reports sent with this key go to Warehouse ${key.warehouse_number}.` });
}

export async function POST(req: Request): Promise<Response> {
  const sql = await db();
  const key = await findInboxKey(sql, keyFrom(req));
  if (!key) return reply(401, { ok: false, error: "That key is not valid or has been turned off." });
  if (key.warehouse_archived) return reply(409, { ok: false, error: `Warehouse ${key.warehouse_number} is archived.` });
  if (!storageReady()) return reply(503, { ok: false, error: "File storage is not set up." });

  // The PDF: a multipart field named "file", or the raw body.
  let bytes: Uint8Array;
  let name = req.headers.get("x-filename") ?? new URL(req.url).searchParams.get("filename") ?? "";
  try {
    if ((req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
      const file = (await req.formData()).get("file");
      if (!(file instanceof File)) return reply(400, { ok: false, error: 'Send the PDF in a field named "file".' });
      bytes = new Uint8Array(await file.arrayBuffer());
      name = name || file.name;
    } else {
      bytes = new Uint8Array(await req.arrayBuffer());
    }
  } catch {
    return reply(400, { ok: false, error: "The file could not be received." });
  }
  if (!bytes.length) return reply(400, { ok: false, error: "No file was sent." });
  if (bytes.length > MAX_UPLOAD_BYTES) return reply(413, { ok: false, error: "That file is over 50MB." });
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return reply(415, { ok: false, error: "Only PDF files are accepted." });
  name = (name || `sales-report-${new Date().toISOString().slice(0, 10)}.pdf`).slice(0, 200);

  const path = newStoragePath(name);
  try {
    await putFile(path, bytes, "application/pdf");
  } catch {
    return reply(500, { ok: false, error: "The file could not be stored. Send it again." });
  }

  const result = await importSalesReport(sql, {
    warehouseId: key.warehouse_id,
    warehouseNumber: key.warehouse_number,
    file: { path, name, size: bytes.length, type: "application/pdf" },
    userId: key.created_by,
    companyId: key.company_id,
    via: "inbox",
    draftsToo: true,
  });
  await sql`UPDATE inbox_keys SET last_used_at = now() WHERE id = ${key.id}`;

  const site = new URL(req.url).origin;
  if (!result.ok && result.duplicateOf) {
    return reply(200, { ok: true, duplicate: true, id: result.duplicateOf, message: "This file was already received.", review_url: `${site}/sales/${result.duplicateOf}` });
  }
  if (!result.ok) return reply(422, { ok: false, error: result.error });
  return reply(201, {
    ok: true,
    id: result.id,
    status: "waiting for review",
    checks_passed: result.checksPassed,
    report: result.label,
    review_url: `${site}/sales/${result.id}`,
  });
}
