import { Field } from "../ui";
import type { Address } from "@/lib/warehouse";

/* The same address fields on "Add a warehouse" and on a warehouse's own page. */
export function AddressFields({ values }: { values?: Address }) {
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      <div className="sm:col-span-4">
        <Field label="Street" name="street" required defaultValue={values?.street} placeholder="1234 Main St" />
      </div>
      <div className="sm:col-span-2">
        <Field label="Suite or unit" name="suite" defaultValue={values?.suite} placeholder="Suite 100" />
      </div>
      <div className="sm:col-span-3">
        <Field label="City" name="city" required defaultValue={values?.city} placeholder="Orlando" />
      </div>
      <div className="sm:col-span-1">
        <Field label="State" name="state" required defaultValue={values?.state} placeholder="FL" />
      </div>
      <div className="sm:col-span-2">
        <Field label="ZIP" name="zip" required defaultValue={values?.zip} placeholder="32812" />
      </div>
    </div>
  );
}
