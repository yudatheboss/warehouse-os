import Link from "next/link";
import { pieces } from "@/lib/units";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { warehouseLabel } from "@/lib/warehouse";
import { PageTitle, ErrorNote, Button, formatDate, when } from "../../ui";
import { FileUpload } from "../../files/FileUpload";
import { addDeliveryFile } from "../actions";

type Delivery = {
  id: number;
  number: number;
  received_on: Date;
  reference: string;
  supplier: string;
  note: string;
  created_at: Date;
  who: string | null;
};
type Line = {
  product_id: number;
  sku: string;
  name: string;
  qty: number;
  state: string;
  piece_name: string | null;
  pack_size: number | null;
  packs: number | null;
  line_pack_size: number | null;
};
type FileRow = { id: number; filename: string; size_bytes: number; uploaded_at: Date; who: string | null };

function size(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default async function DeliveryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; received?: string; attached?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const { error, received, attached } = await searchParams;
  const did = Number(id);
  if (!Number.isInteger(did)) notFound();

  const sql = await db();
  const [d] = await sql<Delivery[]>`
    SELECT d.id, w.number, d.received_on, d.reference, d.supplier, d.note, d.created_at, u.name AS who
    FROM deliveries d JOIN warehouses w ON w.id = d.warehouse_id LEFT JOIN users u ON u.id = d.created_by
    WHERE d.id = ${did}
  `;
  if (!d) notFound();
  const lines = await sql<Line[]>`
    SELECT p.id AS product_id, p.sku, p.name, m.qty, m.state, p.piece_name, p.pack_size,
           m.packs, m.pack_size AS line_pack_size
    FROM movements m JOIN products p ON p.id = m.product_id
    WHERE m.delivery_id = ${did} AND m.kind = 'received'
    ORDER BY m.id
  `;
  const files = await sql<FileRow[]>`
    SELECT f.id, f.filename, f.size_bytes, f.uploaded_at, u.name AS who
    FROM files f LEFT JOIN users u ON u.id = f.uploaded_by
    WHERE f.owner_type = 'delivery' AND f.owner_id = ${did} AND f.archived_at IS NULL
    ORDER BY f.uploaded_at
  `;
  // Machines count as units; pods count as the packs they arrived in.
  const units = lines.reduce((t, l) => t + (l.packs === null ? l.qty : 0), 0);
  const packs = lines.reduce((t, l) => t + (l.packs ?? 0), 0);
  const summary = [units ? `${units.toLocaleString()} units` : "", packs ? `${packs.toLocaleString()} packs` : ""]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/warehouses/${d.number}`} className="font-semibold text-accent hover:underline">
          Back to {warehouseLabel(d)}
        </Link>
      </p>
      <PageTitle
        sub={`${warehouseLabel(d)} · ${summary || "0 units"}${d.supplier ? ` · ${d.supplier}` : ""}`}
      >
        Delivery of {formatDate(d.received_on)}
        {d.reference ? ` · ${d.reference}` : ""}
      </PageTitle>

      <ErrorNote message={error} />
      {received && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">
          Saved. It is now in {warehouseLabel(d)}.
        </p>
      )}
      {attached && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">
          File attached.
        </p>
      )}

      <section className="mb-6 overflow-hidden rounded-lg border border-line bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
              <th className="px-4 py-3">Product</th>
              <th className="px-4 py-3">Arrived</th>
              <th className="px-4 py-3 text-right">Received</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="border-b border-line last:border-0">
                <td className="px-4 py-3">
                  <Link href={`/products/${l.product_id}`} className="hover:underline">
                    <span className="block font-mono text-xs font-semibold">{l.sku}</span>
                    <span className="font-medium">{l.name}</span>
                  </Link>
                </td>
                <td className="px-4 py-3">{l.state === "processed" ? "Processed" : "Unprocessed"}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  <span className="font-semibold">{l.piece_name ? pieces(l.qty, l) : l.qty.toLocaleString()}</span>
                  {l.packs !== null && (
                    <span className="block text-xs text-muted">
                      {l.packs.toLocaleString()} packs of {l.line_pack_size}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="mb-6 rounded-lg border border-line bg-white p-5">
        <h2 className="mb-3 text-base font-bold">Files</h2>
        {files.length === 0 ? (
          <p className="mb-4 text-sm text-muted">No manifest attached yet.</p>
        ) : (
          <ul className="mb-4 flex flex-col gap-2 text-sm">
            {files.map((f) => (
              <li key={f.id}>
                <a href={`/api/files/${f.id}`} target="_blank" className="font-semibold text-accent hover:underline">
                  {f.filename}
                </a>
                <span className="text-muted">
                  {" "}
                  · {size(f.size_bytes)} · {when(f.uploaded_at)}
                  {f.who ? ` · ${f.who}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        <form action={addDeliveryFile} className="flex flex-col gap-3 border-t border-line pt-4">
          <input type="hidden" name="delivery" value={d.id} />
          <FileUpload label="Attach a file" />
          <div>
            <Button tone="plain">Attach</Button>
          </div>
        </form>
      </section>

      <p className="text-sm text-muted">
        {d.note ? `${d.note}. ` : ""}Recorded {when(d.created_at)}
        {d.who ? ` by ${d.who}` : ""}.
      </p>
    </>
  );
}
