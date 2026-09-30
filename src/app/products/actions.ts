"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db, logActivity, type Tx } from "@/lib/db";
import { nextSku } from "@/lib/sku";
import { parseTable, headerKey } from "@/lib/csv";

/**
 * Products (Master SKUs) are added, edited, imported and archived. There is
 * deliberately no delete: stock movements and sales will point at them.
 */

type Product = {
  id: number;
  sku: string;
  name: string;
  model_number: string;
  upc: string;
  category: string;
  supplier: string;
  notes: string;
  archived_at: Date | null;
};

type Fields = Omit<Product, "id" | "sku" | "archived_at">;

const COLS = ["name", "model_number", "upc", "category", "supplier", "notes"] as const;

function readFields(form: FormData): Fields {
  const get = (k: string) => String(form.get(k) ?? "").trim();
  return {
    name: get("name"),
    model_number: get("model_number"),
    upc: get("upc"),
    category: get("category"),
    supplier: get("supplier"),
    notes: get("notes"),
  };
}

function uniqueViolation(e: unknown): string | null {
  const err = e as { code?: string; constraint_name?: string };
  if (err?.code !== "23505") return null;
  if (err.constraint_name === "products_sku") return "Another product already has that SKU.";
  return "A product with that model number already exists.";
}

async function insertProduct(tx: Tx, f: Fields, sku: string, userId: number | null, source = "") {
  const code = sku || (await nextSku(tx, f.name));
  const [row] = await tx<Product[]>`
    INSERT INTO products (sku, name, model_number, upc, category, supplier, notes, source, created_by)
    VALUES (${code}, ${f.name}, ${f.model_number}, ${f.upc}, ${f.category}, ${f.supplier}, ${f.notes},
            ${source}, ${userId})
    RETURNING id, sku, name, model_number, upc, category, supplier, notes, archived_at
  `;
  await logActivity(tx, {
    userId,
    entity: "product",
    entityId: row.id,
    action: source ? "imported" : "created",
    after: { ...row, ...(source ? { source } : {}) },
  });
  return row;
}

export async function addProduct(form: FormData): Promise<void> {
  const user = await requireUser();
  const f = readFields(form);
  const sku = String(form.get("sku") ?? "").trim().toUpperCase();
  if (!f.name) redirect("/products?error=" + encodeURIComponent("Give the product a name."));

  const sql = await db();
  let id = 0;
  try {
    id = (await sql.begin((tx) => insertProduct(tx, f, sku, user.id))).id;
  } catch (e) {
    const msg = uniqueViolation(e);
    if (msg) redirect("/products?error=" + encodeURIComponent(msg));
    throw e;
  }
  revalidatePath("/products");
  redirect(`/products/${id}?saved=1`);
}

export async function editProduct(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(form.get("id"));
  const f = readFields(form);
  const sku = String(form.get("sku") ?? "").trim().toUpperCase();
  const back = `/products/${id}/edit`;
  if (!f.name) redirect(back + "?error=" + encodeURIComponent("Give the product a name."));
  if (!sku) redirect(back + "?error=" + encodeURIComponent("A product needs a SKU."));

  const sql = await db();
  try {
    await sql.begin(async (tx) => {
      const [before] = await tx<Product[]>`
        SELECT id, sku, name, model_number, upc, category, supplier, notes, archived_at
        FROM products WHERE id = ${id} FOR UPDATE
      `;
      if (!before) return;
      if (before.sku === sku && COLS.every((c) => before[c] === f[c])) return;
      const [after] = await tx<Product[]>`
        UPDATE products SET sku = ${sku}, name = ${f.name}, model_number = ${f.model_number},
          upc = ${f.upc}, category = ${f.category}, supplier = ${f.supplier}, notes = ${f.notes}
        WHERE id = ${id}
        RETURNING id, sku, name, model_number, upc, category, supplier, notes, archived_at
      `;
      await logActivity(tx, { userId: user.id, entity: "product", entityId: id, action: "edited", before, after });
    });
  } catch (e) {
    const msg = uniqueViolation(e);
    if (msg) redirect(back + "?error=" + encodeURIComponent(msg));
    throw e;
  }
  revalidatePath("/products");
  redirect(back + "?saved=1");
}

export async function setProductArchived(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(form.get("id"));
  const archive = form.get("archive") === "1";
  const back = `/products/${id}/edit`;

  const sql = await db();
  try {
    await sql.begin(async (tx) => {
      const [before] = await tx<Product[]>`
        SELECT id, sku, name, model_number, upc, category, supplier, notes, archived_at
        FROM products WHERE id = ${id} FOR UPDATE
      `;
      if (!before || Boolean(before.archived_at) === archive) return;
      const [after] = await tx<Product[]>`
        UPDATE products SET archived_at = ${archive ? tx`now()` : null} WHERE id = ${id}
        RETURNING id, sku, name, model_number, upc, category, supplier, notes, archived_at
      `;
      await logActivity(tx, {
        userId: user.id,
        entity: "product",
        entityId: id,
        action: archive ? "archived" : "restored",
        before,
        after,
      });
    });
  } catch (e) {
    const msg = uniqueViolation(e);
    if (msg) redirect(back + "?error=" + encodeURIComponent(msg));
    throw e;
  }
  revalidatePath("/products");
  redirect(back);
}

/* Header names accepted by the import, all compared after headerKey(). */
const HEADERS: Record<string, keyof Fields | "sku"> = {
  name: "name",
  product: "name",
  productname: "name",
  title: "name",
  description: "name",
  model: "model_number",
  modelnumber: "model_number",
  modelno: "model_number",
  mpn: "model_number",
  upc: "upc",
  barcode: "upc",
  ean: "upc",
  category: "category",
  supplier: "supplier",
  vendor: "supplier",
  notes: "notes",
  note: "notes",
  sku: "sku",
  mastersku: "sku",
  code: "sku",
};

/**
 * Add many products at once from a pasted spreadsheet or CSV. The first row is
 * the header. A row whose SKU or model number is already in use is skipped and
 * reported, never merged into the existing product.
 */
export async function importProducts(form: FormData): Promise<void> {
  const user = await requireUser();
  const text = String(form.get("text") ?? "");
  const file = form.get("file");
  const body = file instanceof File && file.size > 0 ? await file.text() : text;
  const source = String(form.get("source") ?? "").trim() || "Import";
  const fail = (msg: string): never => redirect("/products/import?error=" + encodeURIComponent(msg));

  const rows = parseTable(body);
  if (rows.length < 2) fail("Paste a header row and at least one product.");

  const map = rows[0].map((h) => HEADERS[headerKey(h)]);
  if (!map.includes("name")) fail("The header row needs a Name column.");

  const sql = await db();
  const result = await sql.begin(async (tx) => {
    let added = 0;
    const skipped: string[] = [];
    for (const [i, cells] of rows.slice(1).entries()) {
      const f: Fields = { name: "", model_number: "", upc: "", category: "", supplier: "", notes: "" };
      let sku = "";
      map.forEach((key, c) => {
        if (!key) return;
        if (key === "sku") sku = (cells[c] ?? "").toUpperCase();
        else f[key] = cells[c] ?? "";
      });
      const line = i + 2;
      if (!f.name) {
        skipped.push(`Row ${line}: no name`);
        continue;
      }
      const clash = await tx`
        SELECT 1 FROM products
        WHERE (${sku} <> '' AND upper(sku) = upper(${sku}))
           OR (${f.model_number} <> '' AND upper(model_number) = upper(${f.model_number}) AND archived_at IS NULL)
        LIMIT 1
      `;
      if (clash.length) {
        skipped.push(`Row ${line}: ${f.name} is already in the list`);
        continue;
      }
      await insertProduct(tx, f, sku, user.id, source);
      added++;
    }
    return { added, skipped };
  });

  revalidatePath("/products");
  const q = new URLSearchParams({ added: String(result.added) });
  if (result.skipped.length) q.set("skipped", result.skipped.slice(0, 20).join("\n"));
  redirect("/products/import?" + q.toString());
}
