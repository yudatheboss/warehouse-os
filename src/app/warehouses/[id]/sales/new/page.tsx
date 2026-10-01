import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { warehouseLabel } from "@/lib/warehouse";
import { PageTitle, ErrorNote, Field, Button } from "../../../../ui";
import { FileUpload } from "../../../../files/FileUpload";
import { warehouseByNumber } from "../../../load";
import { uploadSalesReport } from "../../../../sales/actions";

export default async function NewSalesReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  const sql = await db();
  const w = await warehouseByNumber(sql, id);
  // The seller is usually the same every time; start from the last one used.
  const [last] = await sql<{ seller_name: string }[]>`
    SELECT seller_name FROM sales_reports WHERE seller_name <> '' ORDER BY id DESC LIMIT 1
  `;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/warehouses/${w.number}`} className="font-semibold text-accent hover:underline">
          Back to {warehouseLabel(w)}
        </Link>
      </p>
      <PageTitle sub={`Sales of stock from ${warehouseLabel(w)}. Nothing changes until you check it and confirm.`}>
        Upload a sales report
      </PageTitle>
      <ErrorNote message={error} />
      <section className="rounded-lg border border-line bg-white p-5">
        <form action={uploadSalesReport} className="flex flex-col gap-4">
          <input type="hidden" name="warehouse" value={w.number} />
          <FileUpload label="Sales report PDF" />
          <Field label="Seller (who sold these)" name="seller_name" required defaultValue={last?.seller_name ?? ""} placeholder="Acme Resale" />
          <div>
            <Button>Read the report</Button>
          </div>
        </form>
      </section>
    </>
  );
}
