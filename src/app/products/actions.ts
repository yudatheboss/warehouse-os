"use server";

import { safeReturn } from "./return-to";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireEditor } from "@/lib/auth";
import { db, logActivity, type Tx } from "@/lib/db";
import { parseTable, headerKey } from "@/lib/csv";

/**
 * Products (Master SKUs) are added, edited, imported and archived. There is
 * deliberately no delete: stock movements and sales will point at them.
 */

type Product = {
  id: number;
  master_id?: number | null;
  sku: string;
  name: string;
  model_number: string;
  upc: string;
  category: string;
  supplier: string;
  notes: string;
  piece_name: string;
  pack_size: number | null;
  archived_at: Date | null;
};

type Fields = Omit<Product, "id" | "sku" | "archived_at">;

const COLS = ["name", "model_number", "upc", "category", "supplier", "notes", "piece_name", "pack_size"] as const;

function readFields(form: FormData): Fields {
  const get = (k: string) => String(form.get(k) ?? "").trim();
  return {
    name: get("name"),
    model_number: get("model_number"),
    upc: get("upc"),
    category: get("category"),
    supplier: get("supplier"),
    notes: get("notes"),
    piece_name: get("piece_name").toLowerCase(),
    pack_size: get("pack_size") ? Number(get("pack_size")) : null,
  };
}

/** Whether the counting fields make sense; null when they do. */
function countingProblem(f: Fields): string | null {
  if (f.pack_size !== null && (!Number.isInteger(f.pack_size) || f.pack_size < 1)) {
    return "Bundle size must be a whole number, 1 or more.";
  }
  if (f.pack_size !== null && f.pack_size > 1 && !f.piece_name) {
    return "Say what one unit is called (for example pod).";
  }
  return null;
}

function uniqueViolation(e: unknown): string | null {
  const err = e as { code?: string; constraint_name?: string };
  if (err?.code !== "23505") return null;
  if (err.constraint_name === "products_sku") return "Another product already has that SKU.";
  if (err.constraint_name === "products_name") return "A product with that name already exists.";
  return "A product with that model number already exists.";
}

/**
 * Why this product would be a second copy of one already here, or null. The
 * same SKU, model number or name (any case) is the same product.
 */
async function duplicateOf(tx: Tx, f: Fields, sku: string, exceptId = 0): Promise<string | null> {
  const [hit] = await tx<{ sku: string; name: string; why: string }[]>`
    SELECT sku, name,
           CASE WHEN upper(sku) = upper(${sku}) THEN 'SKU'
                WHEN ${f.model_number} <> '' AND upper(model_number) = upper(${f.model_number}) THEN 'model number'
                ELSE 'name' END AS why
    FROM products
    WHERE id <> ${exceptId} AND archived_at IS NULL
      AND (upper(sku) = upper(${sku})
           OR (${f.model_number} <> '' AND upper(model_number) = upper(${f.model_number}))
           OR lower(trim(name)) = lower(trim(${f.name})))
    LIMIT 1
  `;
  return hit ? `${hit.name} (${hit.sku}) already has that ${hit.why}.` : null;
}

/** Whether `masterId` can hold `productId` as a model: it exists and is not itself a model. */
async function masterProblem(tx: Tx, masterId: number | null, productId = 0): Promise<string | null> {
  if (!masterId) return null;
  if (masterId === productId) return "A product cannot be its own master.";
  const [m] = await tx<{ master_id: number | null }[]>`SELECT master_id FROM products WHERE id = ${masterId} AND archived_at IS NULL`;
  if (!m) return "That master SKU does not exist.";
  if (m.master_id) return "That product is a model of another master. Pick the master itself.";
  if (productId) {
    const [kids] = await tx`SELECT 1 FROM products WHERE master_id = ${productId} LIMIT 1`;
    if (kids) return "This product is a master with models under it, so it cannot sit under another master.";
  }
  return null;
}

async function insertProduct(tx: Tx, f: Fields, sku: string, userId: number | null, source = "", masterId: number | null = null) {
  const code = sku;
  const [row] = await tx<Product[]>`
    INSERT INTO products (sku, name, model_number, upc, category, supplier, notes, piece_name, pack_size, source, created_by, master_id)
    VALUES (${code}, ${f.name}, ${f.model_number}, ${f.upc}, ${f.category}, ${f.supplier}, ${f.notes},
            ${f.piece_name || null}, ${f.pack_size}, ${source}, ${userId}, ${masterId})
    RETURNING id, sku, name, model_number, upc, category, supplier, notes, coalesce(piece_name, '') AS piece_name, pack_size, archived_at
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
  const user = await requireEditor();
  const f = readFields(form);
  const sku = String(form.get("sku") ?? "").trim().toUpperCase();
  const masterId = Number(form.get("master_id")) || null;
  const returnTo = safeReturn(form.get("return_to"));
  const again = returnTo ? `&add=1&return_to=${encodeURIComponent(returnTo)}` : "";
  const fail = (msg: string): never => redirect("/products?error=" + encodeURIComponent(msg) + again);
  if (!f.name) fail("Give the product a name.");
  if (!sku) fail("Type the product's SKU.");
  const counting = countingProblem(f);
  if (counting) fail(counting);

  const sql = await db();
  let id = 0;
  let problem: string | null = null;
  try {
    id = await sql.begin(async (tx) => {
      problem = (await duplicateOf(tx, f, sku)) ?? (await masterProblem(tx, masterId));
      if (problem) return 0;
      return (await insertProduct(tx, f, sku, user.id, "", masterId)).id;
    });
  } catch (e) {
    const msg = uniqueViolation(e);
    if (msg) fail(msg);
    throw e;
  }
  if (problem) fail(problem);
  revalidatePath("/products");
  if (returnTo) redirect(returnTo);
  redirect(`/products/${id}?saved=1`);
}

export async function editProduct(form: FormData): Promise<void> {
  const user = await requireEditor();
  const id = Number(form.get("id"));
  const f = readFields(form);
  const sku = String(form.get("sku") ?? "").trim().toUpperCase();
  const masterId = Number(form.get("master_id")) || null;
  const back = `/products/${id}/edit`;
  if (!f.name) redirect(back + "?error=" + encodeURIComponent("Give the product a name."));
  if (!sku) redirect(back + "?error=" + encodeURIComponent("A product needs a SKU."));
  const counting = countingProblem(f);
  if (counting) redirect(back + "?error=" + encodeURIComponent(counting));
  let problem: string | null = null;

  const sql = await db();
  try {
    await sql.begin(async (tx) => {
      const [before] = await tx<Product[]>`
        SELECT id, sku, name, model_number, upc, category, supplier, notes, coalesce(piece_name, '') AS piece_name, pack_size, archived_at, master_id
        FROM products WHERE id = ${id} FOR UPDATE
      `;
      if (!before) return;
      if (before.sku === sku && before.master_id === masterId && COLS.every((c) => before[c] === f[c])) return;
      problem = (await duplicateOf(tx, f, sku, id)) ?? (await masterProblem(tx, masterId, id));
      if (problem) return;
      /* Switching between whole units and pieces would change what every
         number already recorded means, so it is refused once stock exists. */
      if (Boolean(before.piece_name) !== Boolean(f.piece_name)) {
        const [m] = await tx`SELECT 1 FROM movements WHERE product_id = ${id} LIMIT 1`;
        if (m) {
          problem = "This product already has stock recorded, so it cannot switch between single items and bundles here.";
          return;
        }
      }
      const [after] = await tx<Product[]>`
        UPDATE products SET sku = ${sku}, name = ${f.name}, model_number = ${f.model_number},
          upc = ${f.upc}, category = ${f.category}, supplier = ${f.supplier}, notes = ${f.notes},
          piece_name = ${f.piece_name || null}, pack_size = ${f.pack_size}, master_id = ${masterId}
        WHERE id = ${id}
        RETURNING id, sku, name, model_number, upc, category, supplier, notes, coalesce(piece_name, '') AS piece_name, pack_size, archived_at, master_id
      `;
      await logActivity(tx, { userId: user.id, entity: "product", entityId: id, action: "edited", before, after });
    });
  } catch (e) {
    const msg = uniqueViolation(e);
    if (msg) redirect(back + "?error=" + encodeURIComponent(msg));
    throw e;
  }
  if (problem) redirect(back + "?error=" + encodeURIComponent(problem));
  revalidatePath("/products");
  redirect(back + "?saved=1");
}

export async function setProductArchived(form: FormData): Promise<void> {
  const user = await requireEditor();
  const id = Number(form.get("id"));
  const archive = form.get("archive") === "1";
  const back = `/products/${id}/edit`;

  const sql = await db();
  try {
    await sql.begin(async (tx) => {
      const [before] = await tx<Product[]>`
        SELECT id, sku, name, model_number, upc, category, supplier, notes, coalesce(piece_name, '') AS piece_name, pack_size, archived_at
        FROM products WHERE id = ${id} FOR UPDATE
      `;
      if (!before || Boolean(before.archived_at) === archive) return;
      const [after] = await tx<Product[]>`
        UPDATE products SET archived_at = ${archive ? tx`now()` : null} WHERE id = ${id}
        RETURNING id, sku, name, model_number, upc, category, supplier, notes, coalesce(piece_name, '') AS piece_name, pack_size, archived_at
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
  const user = await requireEditor();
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
      const f: Fields = { name: "", model_number: "", upc: "", category: "", supplier: "", notes: "", piece_name: "", pack_size: null };
      let sku = "";
      map.forEach((key, c) => {
        if (!key) return;
        if (key === "sku") sku = (cells[c] ?? "").toUpperCase();
        else (f as Record<string, unknown>)[key] = cells[c] ?? ""; // import fills text columns only
      });
      const line = i + 2;
      if (!f.name) {
        skipped.push(`Row ${line}: no name`);
        continue;
      }
      if (!sku) {
        skipped.push(`Row ${line}: ${f.name} has no SKU`);
        continue;
      }
      const clash = await duplicateOf(tx, f, sku);
      if (clash) {
        skipped.push(`Row ${line}: ${clash}`);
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
