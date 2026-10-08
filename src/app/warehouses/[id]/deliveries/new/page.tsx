import Link from "next/link";
import { requireEditor } from "@/lib/auth";
import { db } from "@/lib/db";
import { warehouseLabel } from "@/lib/warehouse";
import { PageTitle, ErrorNote, Field, Button, todayIso } from "../../../../ui";
import { FileUpload } from "../../../../files/FileUpload";
import { warehouseByNumber } from "../../../load";
import { receiveDelivery } from "../../../stock-actions";
import { DeliveryLines } from "./DeliveryLines";

export default async function NewDeliveryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requireEditor();
  const { id } = await params;
  const { error } = await searchParams;
  const sql = await db();
  const w = await warehouseByNumber(sql, id);
  const products = await sql<
    { id: number; sku: string; name: string; model_number: string; category: string; piece_name: string | null; pack_size: number | null }[]
  >`
    SELECT id, sku, name, model_number, category, piece_name, pack_size, (SELECT m.sku FROM products m WHERE m.id = products.master_id) AS master_sku, EXISTS (SELECT 1 FROM products c WHERE c.master_id = products.id) AS has_models FROM products WHERE archived_at IS NULL ORDER BY lower(sku)
  `;

  return (
    <>
      <Link href={`/warehouses/${w.number}`} className="mb-3 inline-block text-sm text-muted hover:text-ink">
        ← {warehouseLabel(w)}
      </Link>
      <PageTitle sub={`Stock arriving at ${warehouseLabel(w)}.`}>Receive a delivery</PageTitle>
      <ErrorNote message={error} />

      <form action={receiveDelivery} className="flex flex-col gap-6">
        <input type="hidden" name="warehouse" value={w.number} />

        <section className="card p-5">
          <h2 className="mb-4 text-base font-bold">Products</h2>
          <DeliveryLines products={products} />
        </section>

        <section className="card p-5">
          <h2 className="mb-4 text-base font-bold">Details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date received" name="received_on" type="date" required defaultValue={todayIso()} />
            <Field label="Reference (PO or manifest number)" name="reference" />
            <Field label="Supplier" name="supplier" defaultValue={user.company} />
            <Field label="Note" name="note" />
            <div className="sm:col-span-2">
              <FileUpload />
            </div>
          </div>
        </section>

        <div>
          <Button>Save delivery</Button>
        </div>
      </form>
    </>
  );
}
