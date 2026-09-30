import { notFound } from "next/navigation";
import type { Sql } from "@/lib/db";
import type { Warehouse } from "@/lib/warehouse";

/** The warehouse a /warehouses/[number]/... URL names, or a 404. */
export async function warehouseByNumber(sql: Sql, param: string): Promise<Warehouse> {
  const num = Number(param);
  if (!Number.isInteger(num)) notFound();
  const [w] = await sql<Warehouse[]>`
    SELECT id, number, street, suite, city, state, zip, archived_at FROM warehouses WHERE number = ${num}
  `;
  if (!w) notFound();
  return w;
}
