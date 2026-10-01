import { Field } from "../ui";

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
      <Field label="Counted by the piece: piece name" name="piece_name" defaultValue={v.piece_name} placeholder="pod (blank for whole units)" />
      <Field label="Pieces in a pack you supply" name="pack_size" type="number" defaultValue={v.pack_size} placeholder="12" />
    </div>
  );
}
