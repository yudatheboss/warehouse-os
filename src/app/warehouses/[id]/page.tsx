import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { stockInWarehouse } from "@/lib/stock";
import { formatAddress, warehouseLabel } from "@/lib/warehouse";
import { ErrorNote, formatDate } from "../../ui";
import { dollars } from "@/lib/reports/money";
import { byPiece, inPacks, pieces } from "@/lib/units";
import { warehouseByNumber } from "../load";
import { SalesReportButton } from "../../sales/SalesReportButton";

type ReportRow = {
  id: number;
  status: string;
  report_date: Date | null;
  report_label: string;
  units: number;
  gross_cents: number;
  checks_passed: boolean;
};

type DeliveryRow = {
  id: number;
  received_on: Date;
  reference: string;
  supplier: string;
  units: number;
  packs: number;
  files: number;
};

/**
 * A warehouse's own page: what is in it and what has arrived. Editing the
 * address is one tap away, not the first thing on the screen.
 */
export default async function WarehousePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; received?: string; processed?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const { error, received, processed } = await searchParams;
  const sql = await db();
  const w = await warehouseByNumber(sql, id);

  const stock = await stockInWarehouse(sql, w.id);
  const deliveries = await sql<DeliveryRow[]>`
    SELECT d.id, d.received_on, d.reference, d.supplier,
           coalesce((SELECT sum(m.qty) FROM movements m WHERE m.delivery_id = d.id AND m.kind = 'received' AND m.packs IS NULL), 0)::int AS units,
           coalesce((SELECT sum(m.packs) FROM movements m WHERE m.delivery_id = d.id AND m.kind = 'received'), 0)::int AS packs,
           (SELECT count(*) FROM files f WHERE f.owner_type = 'delivery' AND f.owner_id = d.id AND f.archived_at IS NULL)::int AS files
    FROM deliveries d
    WHERE d.warehouse_id = ${w.id}
    ORDER BY d.received_on DESC, d.id DESC
  `;

  const reports = await sql<ReportRow[]>`
    SELECT id, status, report_date, report_label, units, gross_cents, checks_passed FROM sales_reports
    WHERE warehouse_id = ${w.id} AND status <> 'discarded'
    ORDER BY status = 'draft' DESC, report_date DESC NULLS LAST, id DESC
  `;

  /* The tiles count whole units. Pods are not added to machines: they show on
     their own line, in pods and packs. */
  const pieceRows = stock.filter(byPiece);
  const totals = stock.filter((r) => !byPiece(r)).reduce(
    (t, r) => ({ total: t.total + r.total, processed: t.processed + r.processed, unprocessed: t.unprocessed + r.unprocessed }),
    { total: 0, processed: 0, unprocessed: 0 },
  );

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/" className="font-semibold text-accent hover:underline">
          All warehouses
        </Link>
      </p>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{warehouseLabel(w)}</h1>
          <p className="mt-1 text-sm text-muted">
            {w.archived_at ? "Archived. " : ""}
            {formatAddress(w) || "No address yet"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!w.archived_at && (
            <>
              <Link
                href={`/warehouses/${w.number}/deliveries/new`}
                className="flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-md bg-accent px-3 text-sm font-semibold text-white hover:bg-accent/90 sm:flex-none sm:px-4"
              >
                Receive delivery
              </Link>
              <SalesReportButton warehouse={w.number} />
            </>
          )}
          <Link
            href={`/warehouses/${w.number}/edit`}
            className="flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-ground sm:flex-none sm:px-4"
          >
            Edit
          </Link>
        </div>
      </div>

      <ErrorNote message={error} />
      {received && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">
          Delivery received.
        </p>
      )}
      {processed && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">
          {Number(processed).toLocaleString()} marked processed.
        </p>
      )}

      <div className="mb-8 grid grid-cols-3 gap-3">
        {[
          [pieceRows.length ? "Units on hand" : "On hand", totals.total],
          ["Processed", totals.processed],
          ["Unprocessed", totals.unprocessed],
        ].map(([label, n]) => (
          <div key={label} className="min-w-0 rounded-lg border border-line bg-white px-3 py-3 sm:px-4">
            <div className="text-xs font-semibold text-muted">{label}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{Number(n).toLocaleString()}</div>
          </div>
        ))}
        {/* A bundled product gets its own tile: its units never add to the others. */}
        {pieceRows.map((r) => (
          <Link
            key={r.product_id}
            href={`/products/${r.product_id}`}
            className="col-span-3 flex flex-wrap items-baseline justify-between gap-x-4 rounded-lg border border-line bg-white px-3 py-3 hover:bg-ground sm:px-4"
          >
            <span className="text-xs font-semibold text-muted">
              {r.sku} on hand <span className="font-normal">· {r.name}</span>
            </span>
            <span className="tabular-nums">
              <span className="text-2xl font-bold">{r.total.toLocaleString()}</span>{" "}
              <span className="text-muted">{r.piece_name}s</span>
              {inPacks(r.total, r) && <span className="text-sm text-muted"> · {inPacks(r.total, r)}</span>}
            </span>
          </Link>
        ))}
      </div>

      <section className="mb-8">
        <h2 className="mb-3 text-base font-bold">Stock</h2>
        {stock.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">
            Nothing here yet. Receive a delivery to add stock.
          </p>
        ) : (
          <ul className="overflow-hidden rounded-lg border border-line bg-white">
            {stock.map((r) => (
              <li key={r.product_id} className="flex flex-col gap-2 border-b border-line px-4 py-3 last:border-0 sm:flex-row sm:items-center sm:gap-4">
                <Link href={`/products/${r.product_id}`} className="min-w-0 flex-1 hover:underline">
                  <span className="block font-mono text-xs font-semibold">{r.sku}</span>
                  <span className="font-medium">{r.name}</span>
                </Link>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
                  <span className="whitespace-nowrap">
                    <span className={`font-semibold ${r.processed < 0 ? "text-danger" : ""}`}>{r.processed.toLocaleString()}</span>{" "}
                    <span className="text-muted">processed</span>
                  </span>
                  <span className="whitespace-nowrap">
                    <span className="font-semibold">{r.unprocessed.toLocaleString()}</span>{" "}
                    <span className="text-muted">unprocessed</span>
                  </span>
                  <span className="whitespace-nowrap">
                    <span className="font-bold">{r.total.toLocaleString()}</span>{" "}
                    <span className="text-muted">{byPiece(r) ? `${r.piece_name}s on hand` : "on hand"}</span>
                  </span>
                  {inPacks(r.total, r) && <span className="w-full text-muted">{inPacks(r.total, r)}</span>}
                </div>
                {r.unprocessed > 0 && !w.archived_at && (
                  <Link
                    href={`/warehouses/${w.number}/process?product=${r.product_id}`}
                    className="text-sm font-semibold text-accent hover:underline sm:w-32 sm:text-right"
                  >
                    Mark processed
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-base font-bold">Sales reports</h2>
        {reports.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">
            No sales reports yet.
          </p>
        ) : (
          <ul className="overflow-hidden rounded-lg border border-line bg-white">
            {reports.map((r) => (
              <li key={r.id} className="border-b border-line last:border-0">
                <Link href={`/sales/${r.id}`} className="flex flex-col gap-0.5 px-4 py-3 hover:bg-ground">
                  <span className="font-medium">
                    {r.report_date ? formatDate(r.report_date) : r.report_label}
                    {r.status === "draft" && (
                      <span className={`ml-2 text-sm font-semibold ${r.checks_passed ? "text-danger" : "text-danger"}`}>
                        {r.checks_passed ? "Needs review" : "Failed its checks"}
                      </span>
                    )}
                  </span>
                  <span className="text-sm text-muted">
                    {r.units.toLocaleString()} units · {dollars(r.gross_cents)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-base font-bold">Deliveries</h2>
        {deliveries.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-white px-4 py-8 text-center text-sm text-muted">
            No deliveries yet.
          </p>
        ) : (
          <ul className="overflow-hidden rounded-lg border border-line bg-white">
            {deliveries.map((d) => (
              <li key={d.id} className="border-b border-line last:border-0">
                <Link href={`/deliveries/${d.id}`} className="flex flex-col gap-0.5 px-4 py-3 hover:bg-ground">
                  <span className="font-medium">
                    {formatDate(d.received_on)}
                    {d.reference ? ` · ${d.reference}` : ""}
                  </span>
                  <span className="text-sm text-muted">
                    {[d.units ? `${d.units.toLocaleString()} units` : "", d.packs ? `${d.packs.toLocaleString()} bundles` : ""]
                      .filter(Boolean)
                      .join(" · ") || "0 units"}
                    {d.supplier ? ` · ${d.supplier}` : ""}
                    {d.files ? ` · ${d.files} ${d.files === 1 ? "file" : "files"}` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
