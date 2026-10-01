import { Field } from "../ui";
import { BundleFields } from "./BundleFields";

/* The same fields on "Add a product" and on a product's own page. */
export function ProductFields({
  values,
  skuHint,
}: {
  values?: Partial<Record<string, string>>;
  skuHint?: string;
}) {
  const v = values ?? {};
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" name="name" required defaultValue={v.name} placeholder="Nespresso Vertuo Next (Chrome)" />
      <Field label="SKU" name="sku" defaultValue={v.sku} placeholder={skuHint} />
      <Field label="Model number" name="model_number" defaultValue={v.model_number} placeholder="ENV120C" />
      <Field label="UPC" name="upc" defaultValue={v.upc} />
      <Field label="Category" name="category" defaultValue={v.category} placeholder="VERTUO" />
      <Field label="Supplier" name="supplier" defaultValue={v.supplier} />
      <div className="sm:col-span-2">
        <Field label="Notes" name="notes" defaultValue={v.notes} />
      </div>
      <BundleFields unit={v.piece_name} size={v.pack_size} />
    </div>
  );
}
