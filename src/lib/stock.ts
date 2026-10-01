import type { Sql, Tx } from "./db";

/**
 * Stock on hand, worked out from movements. Nothing here reads a stored total,
 * because there is none: see the movements table in db.ts.
 */

export type StockRow = {
  product_id: number;
  sku: string;
  name: string;
  piece_name: string | null; // counted by the piece (pods): every number is pieces
  pack_size: number | null;
  processed: number;
  unprocessed: number;
  total: number;
};

/** Every product with stock in one warehouse. */
export async function stockInWarehouse(sql: Sql, warehouseId: number): Promise<StockRow[]> {
  return sql<StockRow[]>`
    SELECT p.id AS product_id, p.sku, p.name, p.piece_name, p.pack_size,
           coalesce(sum(m.qty) FILTER (WHERE m.state = 'processed'), 0)::int   AS processed,
           coalesce(sum(m.qty) FILTER (WHERE m.state = 'unprocessed'), 0)::int AS unprocessed,
           coalesce(sum(m.qty), 0)::int AS total
    FROM movements m JOIN products p ON p.id = m.product_id
    WHERE m.warehouse_id = ${warehouseId}
    GROUP BY p.id, p.sku, p.name, p.piece_name, p.pack_size
    HAVING sum(m.qty) <> 0
    ORDER BY lower(p.sku)
  `;
}

export type ProductStock = {
  warehouse_id: number;
  number: number;
  processed: number;
  unprocessed: number;
  total: number;
};

/** One product's stock in each warehouse that holds any. */
export async function stockOfProduct(sql: Sql, productId: number): Promise<ProductStock[]> {
  return sql<ProductStock[]>`
    SELECT w.id AS warehouse_id, w.number,
           coalesce(sum(m.qty) FILTER (WHERE m.state = 'processed'), 0)::int   AS processed,
           coalesce(sum(m.qty) FILTER (WHERE m.state = 'unprocessed'), 0)::int AS unprocessed,
           coalesce(sum(m.qty), 0)::int AS total
    FROM movements m JOIN warehouses w ON w.id = m.warehouse_id
    WHERE m.product_id = ${productId}
    GROUP BY w.id, w.number
    HAVING sum(m.qty) <> 0
    ORDER BY w.number
  `;
}

/** How many units of one product sit unprocessed in one warehouse. Locks nothing. */
export async function unprocessedCount(tx: Tx | Sql, warehouseId: number, productId: number): Promise<number> {
  const [row] = await tx<{ n: number }[]>`
    SELECT coalesce(sum(qty), 0)::int AS n FROM movements
    WHERE warehouse_id = ${warehouseId} AND product_id = ${productId} AND state = 'unprocessed'
  `;
  return row.n;
}

export type HistoryEvent = {
  event_id: string;
  at: Date;
  kind: string;
  warehouse_number: number;
  delivery_id: number | null;
  report_id: number | null;
  reference: string | null;
  supplier: string | null;
  who: string | null;
  packs: number | null; // a delivery of a bundled product: bundles and their size
  pack_size: number | null;
  change: number; // net change to units on hand
  processed_change: number;
  unprocessed_change: number;
};

/**
 * A product's whole life, one row per event, oldest first: every delivery, every
 * processing step, and later every sale and return. Rows of one event (the two
 * sides of "20 processed") are folded into one.
 */
export async function productHistory(sql: Sql, productId: number): Promise<HistoryEvent[]> {
  return sql<HistoryEvent[]>`
    SELECT m.event_id, min(m.at) AS at, min(m.kind) AS kind, min(w.number) AS warehouse_number,
           min(m.delivery_id) AS delivery_id, min(m.report_id) AS report_id, min(d.reference) AS reference, min(d.supplier) AS supplier,
           min(u.name) AS who,
           sum(m.packs)::int AS packs, min(m.pack_size) AS pack_size,
           sum(m.qty)::int AS change,
           coalesce(sum(m.qty) FILTER (WHERE m.state = 'processed'), 0)::int   AS processed_change,
           coalesce(sum(m.qty) FILTER (WHERE m.state = 'unprocessed'), 0)::int AS unprocessed_change
    FROM movements m
    JOIN warehouses w ON w.id = m.warehouse_id
    LEFT JOIN deliveries d ON d.id = m.delivery_id
    LEFT JOIN users u ON u.id = m.created_by
    WHERE m.product_id = ${productId}
    GROUP BY m.event_id
    ORDER BY min(m.at), min(m.id)
  `;
}
