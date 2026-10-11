import { Field } from "../ui";
import { BundleFields } from "./BundleFields";

/* The same fields on "Add a product" and on a product's own page. */
export function ProductFields({
  values,
  masters = [],
  selfId,
  supplier = "",
}: {
  values?: Partial<Record<string, string>>;
  masters?: { id: number; sku: string; name: string }[];
  selfId?: number;
  /** For a new product: the supplier company. Every product's supplier is that company, so it is not picked. */
  supplier?: string;
}) {
  const v = values ?? {};
  const options = masters.filter((m) => m.id !== selfId);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" name="name" required defaultValue={v.name} placeholder="Nespresso Vertuo Next (Chrome)" />
      <Field label="SKU" name="sku" required defaultValue={v.sku} placeholder="ENV120C" />
      <Field label="Model number" name="model_number" defaultValue={v.model_number} placeholder="ENV120C" />
      <Field label="UPC" name="upc" defaultValue={v.upc} />
      <Field label="Category" name="category" defaultValue={v.category} placeholder="VERTUO" />
      <input type="hidden" name="supplier" value={v.supplier ?? supplier} />
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        <span className="font-semibold">Part of (master SKU)</span>
        <select
          name="master_id"
          defaultValue={v.master_id ?? ""}
          className="min-h-11 rounded-xl border border-line bg-white px-3 text-base"
        >
          <option value="">Nothing. This is its own product or a master.</option>
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} ({m.sku})
            </option>
          ))}
        </select>
        <span className="text-xs text-muted">Pick the master when this is one model of something sold under one listing.</span>
      </label>
      <div className="sm:col-span-2">
        <Field label="Notes" name="notes" defaultValue={v.notes} />
      </div>
      <BundleFields unit={v.piece_name} size={v.pack_size} />
    </div>
  );
}
