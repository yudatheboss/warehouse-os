import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { productHistory, stockOfProduct, type HistoryEvent } from "@/lib/stock";
import { when } from "../../ui";

type Product = {
  id: number;
  sku: string;
  name: string;
  model_number: string;
  upc: string;
  category: string;
  supplier: string;
  archived_at: Date | null;
};

/* What happened, in words. New kinds (sold, returned) get a line here when
   they are built. */
function describe(e: HistoryEvent): string {
  if (e.kind === "received") {
    const state = e.processed_change > 0 ? "processed" : "unprocessed";
    return `Received ${e.change.toLocaleString()} at Warehouse ${e.warehouse_number}, ${state}`;
  }
  if (e.kind === "processed") {
    return `${e.processed_change.toLocaleString()} marked processed at Warehouse ${e.warehouse_number}`;
  }
  return `${e.kind} ${e.change} at Warehouse ${e.warehouse_number}`;
}

/**
 * A product's own page: where it is and everything that has ever happened to
 * it, from the delivery it arrived on to (later) every sale.
 */
export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const { saved } = await searchParams;
  const pid = Number(id);
  if (!Number.isInteger(pid)) notFound();

  const sql = await db();
  const [p] = await sql<Product[]>`
    SELECT id, sku, name, model_number, upc, category, supplier, archived_at FROM products WHERE id = ${pid}
  `;
  if (!p) notFound();
  const stock = await stockOfProduct(sql, pid);
  const history = await productHistory(sql, pid);

  // Running balance, oldest first, then shown newest first.
  const rows = history
    .reduce<(HistoryEvent & { balance: number })[]>((acc, e) => {
      const prev = acc.length ? acc[acc.length - 1].balance : 0;
      acc.push({ ...e, balance: prev + e.change });
      return acc;
    }, [])
    .reverse();
  const total = stock.reduce((t, s) => t + s.total, 0);

  const facts = [
    ["Model number", p.model_number],
    ["UPC", p.upc],
    ["Category", p.category],
    ["Supplier", p.supplier],
  ].filter(([, v]) => v);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/products" className="font-semibold text-accent hover:underline">
          All products
        </Link>
      </p>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold">{p.sku}</p>
          <h1 className="text-2xl font-extrabold tracking-tight text-balance">{p.name}</h1>
          {facts.length > 0 && (
            <p className="mt-1 text-sm text-muted">{facts.map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
          )}
          {p.archived_at && <p className="mt-1 text-sm font-semibold text-muted">Archived</p>}
        </div>
        <Link
          href={`/products/${p.id}/edit`}
          className="flex min-h-11 shrink-0 items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-ground"
        >
          Edit product
        </Link>
      </div>

      {saved && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">Saved.</p>
      )}

      <section className="mb-8">
        <h2 className="mb-3 text-base font-bold">
          On hand <span className="tabular-nums">{total.toLocaleString()}</span>
        </h2>
        {stock.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-white px-4 py-6 text-center text-sm text-muted">
            None in any warehouse.
          </p>
        ) : (
          <ul className="overflow-hidden rounded-lg border border-line bg-white">
            {stock.map((s) => (
              <li key={s.warehouse_id} className="flex flex-col gap-1 border-b border-line px-4 py-3 last:border-0 sm:flex-row sm:items-center sm:gap-4">
                <Link href={`/warehouses/${s.number}`} className="flex-1 font-medium hover:underline">
                  Warehouse {s.number}
                </Link>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
                  <span className="whitespace-nowrap">
                    <span className="font-semibold">{s.processed.toLocaleString()}</span>{" "}
                    <span className="text-muted">processed</span>
                  </span>
                  <span className="whitespace-nowrap">
                    <span className="font-semibold">{s.unprocessed.toLocaleString()}</span>{" "}
                    <span className="text-muted">unprocessed</span>
                  </span>
                  <span className="whitespace-nowrap">
                    <span className="font-bold">{s.total.toLocaleString()}</span>{" "}
                    <span className="text-muted">on hand</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-base font-bold">History</h2>
        {rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-white px-4 py-6 text-center text-sm text-muted">
            Nothing has happened to this product yet.
          </p>
        ) : (
          <ol className="overflow-hidden rounded-lg border border-line bg-white">
            {rows.map((e) => (
              <li key={e.event_id} className="flex items-start gap-4 border-b border-line px-4 py-3 last:border-0">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">{describe(e)}</p>
                  <p className="text-muted">
                    {when(e.at)}
                    {e.who ? ` · ${e.who}` : ""}
                    {e.delivery_id && (
                      <>
                        {" · "}
                        <Link href={`/deliveries/${e.delivery_id}`} className="font-semibold text-accent hover:underline">
                          {e.reference ? `Delivery ${e.reference}` : "Delivery"}
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <div className="shrink-0 text-right text-sm tabular-nums">
                  {/* Processing moves units between piles; the total does not change. */}
                  <p className={`font-semibold ${e.change > 0 ? "text-accent" : e.change < 0 ? "text-danger" : "text-muted"}`}>
                    {e.change === 0 ? "No change" : `${e.change > 0 ? "+" : ""}${e.change.toLocaleString()}`}
                  </p>
                  <p className="text-muted">{e.balance.toLocaleString()} total</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
