import Link from "next/link";
import { requireEditor } from "@/lib/auth";
import { PageTitle, ErrorNote, Button } from "../../ui";
import { AddressFields } from "../AddressFields";
import { addWarehouse } from "../actions";

export default async function NewWarehousePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireEditor();
  const { error } = await searchParams;
  return (
    <>
      <Link href="/warehouses" className="mb-3 inline-block text-sm text-muted hover:text-ink">
        ← Warehouses
      </Link>
      <PageTitle sub="Enter its address. The app gives it the next number.">Add a warehouse</PageTitle>
      <ErrorNote message={error} />
      <section className="card p-5">
        <form action={addWarehouse} className="flex flex-col gap-4">
          <AddressFields />
          <div>
            <Button>Add warehouse</Button>
          </div>
        </form>
      </section>
    </>
  );
}
