import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { unprocessedCount } from "@/lib/stock";
import { warehouseLabel } from "@/lib/warehouse";
import { PageTitle, ErrorNote, Field, Button } from "../../../ui";
import { warehouseByNumber } from "../../load";
import { markProcessed } from "../../stock-actions";

export default async function ProcessPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ product?: string; error?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const { product, error } = await searchParams;
  const sql = await db();
  const w = await warehouseByNumber(sql, id);
  const pid = Number(product);
  if (!Number.isInteger(pid)) notFound();
  const [p] = await sql<{ id: number; sku: string; name: string; piece_name: string | null; pack_size: number | null }[]>`
    SELECT id, sku, name, piece_name, pack_size FROM products WHERE id = ${pid}
  `;
  if (!p) notFound();
  const waiting = await unprocessedCount(sql, w.id, p.id);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/warehouses/${w.number}`} className="font-semibold text-accent hover:underline">
          Back to {warehouseLabel(w)}
        </Link>
      </p>
      <PageTitle sub={`${p.sku} · ${p.name}`}>Mark processed</PageTitle>
      <ErrorNote message={error} />
      <section className="rounded-lg border border-line bg-white p-5">
        <p className="mb-4 text-sm">
          <span className="text-2xl font-bold tabular-nums">{waiting.toLocaleString()}</span>{" "}
          <span className="text-muted">
            {p.piece_name ? `${p.piece_name}s` : "units"} unprocessed at {warehouseLabel(w)}.
          </span>
        </p>
        {waiting > 0 && (
          <form action={markProcessed} className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <input type="hidden" name="warehouse" value={w.number} />
            <input type="hidden" name="product" value={p.id} />
            <Field label="How many are now processed?" name="qty" type="number" required defaultValue={String(waiting)} />
            <Button>Mark processed</Button>
          </form>
        )}
      </section>
    </>
  );
}
