import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { PageTitle, ErrorNote, Button } from "../../ui";
import { AddressFields } from "../AddressFields";
import { addWarehouse } from "../actions";

export default async function NewWarehousePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser();
  const { error } = await searchParams;
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/" className="font-semibold text-accent hover:underline">
          All warehouses
        </Link>
      </p>
      <PageTitle sub="Enter its address. The app gives it the next number.">Add a warehouse</PageTitle>
      <ErrorNote message={error} />
      <section className="rounded-lg border border-line bg-white p-5">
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
