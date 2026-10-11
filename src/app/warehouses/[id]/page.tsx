import Link from "next/link";
import { canEdit, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { stockInWarehouse } from "@/lib/stock";
import { formatAddress, warehouseLabel } from "@/lib/warehouse";
import { CountUp, ErrorNote, formatDate } from "../../ui";
import { Tabs } from "../../Tabs";
import { WarehouseArt } from "../WarehouseArt";
import { dollars } from "@/lib/reports/money";
import { byPiece, inPacks } from "@/lib/units";
import { warehouseByNumber } from "../load";
import { SalesReportButton } from "../../sales/SalesReportButton";
import { pushedSql, softwareOf } from "@/lib/sales";

type ReportRow = {
  id: number;
  status: string;
  report_date: Date | null;
  report_label: string;
  units: number;
  gross_cents: number;
  checks_passed: boolean;
  created_at: Date;
  seller_name: string;
  pushed: boolean;
};

type DeliveryRow = {
  id: number;
  received_on: Date;
  reference: string;
  supplier: string;
  units: number;
  packs: number;
  files: number;
  created_at: Date;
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
  searchParams: Promise<{ error?: string; received?: string; processed?: string; tab?: string }>;
}) {
  const edit = canEdit(await requireUser());
  const { id } = await params;
  const { error, received, processed, tab: tabParam } = await searchParams;
  const sql = await db();
  const w = await warehouseByNumber(sql, id);

  const stock = await stockInWarehouse(sql, w.id);
  const deliveries = await sql<DeliveryRow[]>`
    SELECT d.id, d.received_on, d.reference, d.supplier,
           coalesce((SELECT sum(m.qty) FROM movements m WHERE m.delivery_id = d.id AND m.kind = 'received' AND m.packs IS NULL), 0)::int AS units,
           coalesce((SELECT sum(m.packs) FROM movements m WHERE m.delivery_id = d.id AND m.kind = 'received'), 0)::int AS packs,
           (SELECT count(*) FROM files f WHERE f.owner_type = 'delivery' AND f.owner_id = d.id AND f.archived_at IS NULL)::int AS files,
           d.created_at
    FROM deliveries d
    WHERE d.warehouse_id = ${w.id}
    ORDER BY d.received_on DESC, d.id DESC
  `;

  const reports = await sql<ReportRow[]>`
    SELECT r.id, r.status, r.report_date, r.report_label, r.units, r.gross_cents, r.checks_passed, r.created_at, r.seller_name,
           ${sql.unsafe(pushedSql("r"))} AS pushed
    FROM sales_reports r
    WHERE r.warehouse_id = ${w.id} AND r.status <> 'discarded'
    ORDER BY r.status = 'draft' DESC, r.report_date DESC NULLS LAST, r.id DESC
  `;

  /* The tiles count whole units. Pods are not added to machines: they show on
     their own line, in pods and packs. */
  const totals = stock.filter((r) => !byPiece(r)).reduce(
    (t, r) => ({ total: t.total + r.total, processed: t.processed + r.processed, unprocessed: t.unprocessed + r.unprocessed }),
    { total: 0, processed: 0, unprocessed: 0 },
  );

  const drafts = reports.filter((r) => r.status === "draft").length;
  // A tab the person picked always wins; with none picked, reports waiting for review open first.
  const tab = tabParam === "stock" || tabParam === "deliveries" || tabParam === "sales" ? tabParam : drafts ? "sales" : "stock";
  const base = `/warehouses/${w.number}`;

  return (
    <>
      <Link href="/warehouses" className="mb-3 inline-block text-sm text-muted hover:text-ink">
        ← Warehouses
      </Link>

      <section className="card mb-5 overflow-hidden">
        <WarehouseArt number={w.number} className="h-24 w-full sm:h-28" />
        <div className="flex flex-col gap-4 px-5 pb-5 pt-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{warehouseLabel(w)}</h1>
            <p className="text-sm text-muted">
              {w.archived_at ? "Archived. " : ""}
              {formatAddress(w) || "No address yet"}
              {edit && (
                <>
                  {" · "}
                  <Link href={`${base}/edit`} className="hover:text-ink hover:underline">
                    Edit
                  </Link>
                </>
              )}
            </p>
          </div>
          {edit && !w.archived_at && (
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <Link
                href={`${base}/deliveries/new`}
                className="press flex min-h-11 items-center justify-center whitespace-nowrap rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink/85 sm:px-5"
              >
                Receive delivery
              </Link>
              <SalesReportButton warehouse={w.number} />
            </div>
          )}
        </div>
      </section>

      <ErrorNote message={error} />
      {received && <p className="mb-4 rounded-xl bg-accent-soft px-4 py-2.5 text-sm text-accent">Delivery received.</p>}
      {processed && (
        <p className="mb-4 rounded-xl bg-accent-soft px-4 py-2.5 text-sm text-accent">{Number(processed).toLocaleString()} marked processed.</p>
      )}

      <div className="mb-5 grid grid-cols-3 gap-3">
        {(
          [
            ["In stock", totals.total],
            ["Ready", totals.processed],
            ["Waiting", totals.unprocessed],
          ] as const
        ).map(([label, n]) => (
          <div key={label} className="card min-w-0 px-3 py-3 sm:px-4">
            <div className="text-xs text-muted">{label}</div>
            <div className={`mt-0.5 text-xl font-semibold sm:text-2xl ${n < 0 ? "text-danger" : ""}`}>
              <CountUp text={n.toLocaleString()} />
            </div>
          </div>
        ))}
      </div>

      <Tabs
        id="warehouse"
        base={base}
        current={tab}
        tabs={[
          ["stock", "Stock", stock.length],
          ["deliveries", "Deliveries", deliveries.length],
          ["sales", "Sales", reports.length],
        ]}
      />

      {tab === "stock" &&
        (stock.length === 0 ? (
          <p className="card px-4 py-10 text-center text-sm text-muted">Nothing here yet. Receive a delivery to add stock.</p>
        ) : (
          <ul className="card overflow-hidden">
            {[...stock].sort((x, y) => y.total - x.total).map((r) => {
              const ready = r.total > 0 ? Math.max(0, Math.min(1, r.processed / r.total)) : 0;
              return (
                <li key={r.product_id} className="border-b border-line px-4 py-3 last:border-0">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/products/${r.product_id}`} className="min-w-0 hover:underline">
                      <span className="block text-sm font-medium leading-snug">{r.name}</span>
                      <span className="block text-xs text-muted">
                        {r.sku}
                        {r.unprocessed > 0 ? ` · ${r.unprocessed.toLocaleString()} waiting` : ""}
                        {inPacks(r.total, r) ? ` · ${inPacks(r.total, r)}` : ""}
                      </span>
                    </Link>
                    <span className={`shrink-0 text-right text-lg font-semibold tabular-nums ${r.total < 0 ? "text-danger" : ""}`}>
                      {r.total.toLocaleString()}
                      {byPiece(r) && <span className="ml-1 text-xs font-normal text-muted">{r.piece_name}s</span>}
                    </span>
                  </div>
                  {r.total > 0 && (
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-amber-200">
                      <div className="animate-grow h-full rounded-full bg-accent" style={{ width: `${ready * 100}%` }} />
                    </div>
                  )}
                  {edit && r.unprocessed > 0 && !w.archived_at && (
                    <Link href={`${base}/process?product=${r.product_id}`} className="mt-2 inline-block text-xs font-semibold text-accent hover:underline">
                      Mark processed
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        ))}

      {tab === "sales" &&
        (reports.length === 0 ? (
          <p className="card px-4 py-10 text-center text-sm text-muted">No sales reports yet.</p>
        ) : (
          <ul className="card overflow-hidden">
            {reports.map((r) => (
              <li key={r.id} className="border-b border-line last:border-0">
                <Link href={`/sales/${r.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-ground/60">
                  <span className="min-w-0">
                    <span className="block font-medium">{r.report_date ? formatDate(r.report_date) : r.report_label}</span>
                    <span className="block text-xs text-muted">
                      {r.units.toLocaleString()} units · {r.pushed ? `sent by ${softwareOf(r.seller_name)}` : "uploaded"} {formatDate(r.created_at)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums">{dollars(r.gross_cents)}</span>
                    {r.status === "draft" && (
                      <span className="block text-xs font-semibold text-danger">{r.checks_passed ? "Needs review" : "Failed its checks"}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ))}

      {tab === "deliveries" &&
        (deliveries.length === 0 ? (
          <p className="card px-4 py-10 text-center text-sm text-muted">No deliveries yet.</p>
        ) : (
          <ul className="card overflow-hidden">
            {deliveries.map((d) => (
              <li key={d.id} className="border-b border-line last:border-0">
                <Link href={`/deliveries/${d.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-ground/60">
                  <span className="min-w-0">
                    <span className="block font-medium">{d.reference || "Delivery"}</span>
                    <span className="block text-xs text-muted">
                      {formatDate(d.received_on)}
                      {d.files ? ` · ${d.files} ${d.files === 1 ? "file" : "files"}` : ""}
                      {` · added ${formatDate(d.created_at)}`}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
                    {[d.units ? `${d.units.toLocaleString()} units` : "", d.packs ? `${d.packs.toLocaleString()} bundles` : ""]
                      .filter(Boolean)
                      .join(" · ") || "0 units"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </>
  );
}
