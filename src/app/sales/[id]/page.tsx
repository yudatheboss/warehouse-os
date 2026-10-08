import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { warehouseLabel } from "@/lib/warehouse";
import { dollars } from "@/lib/reports/money";
import type { Check } from "@/lib/reports/types";
import { AttachButton } from "../../files/AttachButton";
import { duplicateLines, processedOnHand, pushedSql, reportGroups, softwareOf, suggestProducts, type ProductOption } from "@/lib/sales";
import { parties } from "@/lib/companies";
import { ErrorNote, Button, formatDate, when } from "../../ui";
import { bundle, bundles, byPiece, pieces, type Counting } from "@/lib/units";

/** "7 × 10-pack = 70 pods · $10.43 per pack · $1.04 per pod". Prices are per bundle first. */
function bundleLine(g: { qty: number; pieces_per_sale: number; gross_cents: number }, p: Counting): string {
  const units = g.qty * g.pieces_per_sale;
  const perPack = g.qty ? Math.round(g.gross_cents / g.qty) : 0;
  const perUnit = units ? Math.round(g.gross_cents / units) : 0;
  return `${bundles(g.qty, g.pieces_per_sale)} = ${pieces(units, p)} · ${dollars(perPack)} per pack · ${dollars(perUnit)} per ${p.piece_name}`;
}
import { confirmReport, discardReport, saveMatches } from "../actions";
import { SaveOnChangeNumber } from "../SaveOnChange";
import { ProductPicker, type PickerProduct } from "../../products/ProductPicker";

type Report = {
  id: number;
  status: "draft" | "confirmed" | "discarded";
  warehouse_id: number;
  number: number;
  report_date: Date | null;
  report_label: string;
  supplier_name: string;
  seller_name: string;
  seller_company_id: number | null;
  supplier_company_id: number | null;
  split_pct: number | null;
  gross_cents: number;
  units: number;
  orders: number;
  supplier_payout_cents: number;
  seller_share_cents: number;
  checks_passed: boolean;
  parsed: { checks: Check[]; format: string; formatVersion: number };
  created_at: Date;
  confirmed_at: Date | null;
  who: string | null;
  pushed: boolean;
};

type Line = {
  id: number;
  line_no: number;
  sold_on: Date | null;
  order_id: string;
  order_id_truncated: boolean;
  channel: string | null;
  listing_name: string;
  qty: number;
  unit_price_cents: number;
  gross_cents: number;
  supplier_share_cents: number;
  seller_share_cents: number;
  status: string;
  sku: string | null;
  product_id: number | null;
  pieces_per_sale: number;
};

const CHANNEL: Record<string, string> = { tiktok: "TikTok", whatnot: "Whatnot" };

export default async function SalesReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; matched?: string; confirmed?: string }>;
}) {
  const me = await requireUser();
  const { id } = await params;
  const { error, matched, confirmed } = await searchParams;
  const rid = Number(id);
  if (!Number.isInteger(rid)) notFound();

  const sql = await db();
  const [r] = await sql<Report[]>`
    SELECT r.id, r.status, r.warehouse_id, w.number, r.report_date, r.report_label, r.supplier_name, r.seller_name, r.seller_company_id, r.supplier_company_id,
           r.split_pct, r.gross_cents, r.units, r.orders, r.supplier_payout_cents, r.seller_share_cents,
           r.checks_passed, r.parsed, r.created_at, r.confirmed_at, u.name AS who,
           ${sql.unsafe(pushedSql("r"))} AS pushed
    FROM sales_reports r JOIN warehouses w ON w.id = r.warehouse_id LEFT JOIN users u ON u.id = r.created_by
    WHERE r.id = ${rid}
  `;
  if (!r) notFound();

  const allGroups = await reportGroups(sql, rid);
  const allLines = await sql<Line[]>`
    SELECT l.id, l.line_no, l.sold_on, l.order_id, l.order_id_truncated, l.channel, l.listing_name, l.qty,
           l.unit_price_cents, l.gross_cents, l.supplier_share_cents, l.seller_share_cents, l.status,
           p.sku, l.product_id, l.pieces_per_sale
    FROM sale_lines l LEFT JOIN products p ON p.id = l.product_id
    WHERE l.report_id = ${rid} AND (l.status <> 'skipped' OR NOT EXISTS (SELECT 1 FROM sale_lines x WHERE x.report_id = ${rid} AND x.status <> 'skipped'))
    ORDER BY l.line_no
  `;
  // A counted statement's refunds live on their own page; here only what sold.
  const draftView = r.status === "draft";
  const lines = draftView ? allLines : allLines.filter((l) => l.qty > 0);
  const groups = draftView ? allGroups : allGroups.filter((g) => g.qty > 0);
  const refunded = draftView ? [] : allLines.filter((l) => l.qty <= 0 && l.status === "sold");
  const [file] = await sql<{ id: number; filename: string }[]>`
    SELECT id, filename FROM files WHERE owner_type = 'sales_report' AND owner_id = ${rid} ORDER BY id LIMIT 1
  `;
  const products = await sql<ProductOption[]>`
    SELECT id, sku, name, model_number, category, piece_name, pack_size FROM products WHERE archived_at IS NULL ORDER BY lower(sku)
  `;
  const productById = new Map(products.map((p) => [p.id, p]));
  const knownNames = await sql<{ product_id: number; example: string }[]>`SELECT product_id, example FROM listing_names`;
  const pickerProducts: PickerProduct[] = products.map((p) => ({
    ...p,
    aliases: knownNames.filter((n) => n.product_id === p.id).map((n) => n.example),
  }));
  const draft = r.status === "draft";
  const dupes = draft ? await duplicateLines(sql, rid) : new Map<number, number>();
  const onHand = await processedOnHand(sql, r.warehouse_id);
  const allMatched = groups.every((g) => g.product_id);
  // The two parties: as recorded on the report, else who they will be.
  const who = await parties(sql, me.company_id);
  const [named] = await sql<{ seller: string | null; supplier: string | null }[]>`
    SELECT (SELECT name FROM companies WHERE id = ${r.seller_company_id}) AS seller,
           (SELECT name FROM companies WHERE id = ${r.supplier_company_id}) AS supplier
  `;
  const sellerName = named.seller ?? who.seller?.name ?? null;
  const supplierName = named.supplier ?? who.supplier?.name ?? null;

  // Units each product will take off, counting only lines that are not duplicates.
  const willSell = new Map<number, number>();
  for (const l of lines) {
    if (!l.product_id || dupes.has(l.id) || l.status === "duplicate") continue;
    willSell.set(l.product_id, (willSell.get(l.product_id) ?? 0) + l.qty * l.pieces_per_sale);
  }
  const shortBy = (productId: number) => (willSell.get(productId) ?? 0) - (onHand.get(productId) ?? 0);

  const title = r.report_date ? formatDate(r.report_date) : r.report_label;
  const badge =
    r.status === "confirmed" ? "Counted" : r.status === "discarded" ? "Discarded" : r.checks_passed ? "Needs review" : "Failed its checks";

  return (
    <>
      <Link href={`/warehouses/${r.number}`} className="mb-3 inline-block text-sm text-muted hover:text-ink">
        ← {warehouseLabel(r)}
      </Link>

      <div className="mb-4">
        <p className="text-sm font-semibold text-muted">
          Sales report · {warehouseLabel(r)} ·{" "}
          <span className={r.status === "confirmed" ? "text-accent" : r.checks_passed ? "" : "text-danger"}>{badge}</span>
        </p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        <p className="mt-1 text-sm text-muted">{r.report_label}</p>
        <p className="mt-1 text-sm font-medium">
          {r.pushed ? `Sent by ${softwareOf(r.seller_name)}` : `Uploaded${r.who ? ` by ${r.who}` : ""}`} {when(r.created_at)}
        </p>
      </div>

      <ErrorNote message={error} />
      {matched && <Note>Saved. These names will be matched automatically from now on.</Note>}
      {confirmed && <Note>Counted. The units are off {warehouseLabel(r)} and every order is saved.</Note>}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Gross" value={dollars(r.gross_cents)} />
        <Tile label="Units" value={r.units.toLocaleString()} />
        <Tile label={`Supplier ${r.split_pct ?? ""}%`} value={dollars(r.supplier_payout_cents)} />
        <Tile label="Seller" value={dollars(r.seller_share_cents)} />
      </div>
      {groups.some((g) => g.product_id && byPiece(productById.get(g.product_id) ?? { piece_name: null, pack_size: null })) && (
        <p className="mb-2 text-sm">
          {groups
            .filter((g) => g.product_id && byPiece(productById.get(g.product_id)!))
            .map((g) => {
              const gp = productById.get(g.product_id!)!;
              return `${gp.name}: ${bundleLine(g, gp)}`;
            })
            .join(". ")}
          .
        </p>
      )}
      <p className="mb-6 text-sm text-muted">
        <span className="font-semibold text-ink">{sellerName ?? "Seller not set"}</span> sold for{" "}
        <span className="font-semibold text-ink">{supplierName ?? "supplier not set"}</span> ·{" "}
        Average sale{" "}
        {dollars(r.units ? Math.round(r.gross_cents / r.units) : 0)}
        {" · "}
        {file ? (
          <a href={`/api/files/${file.id}`} target="_blank" className="font-semibold text-accent hover:underline">
            Open the PDF
          </a>
        ) : (
          <AttachButton owner="sales_report" id={r.id} />
        )}
      </p>

      {refunded.length > 0 && (
        <Link href={`/balance/refunds/${r.id}`} className="mb-6 flex items-center justify-between gap-3 card px-4 py-3 text-sm hover:bg-ground/60">
          <span>
            <span className="font-semibold">Refunds on this statement</span>
            <span className="block text-muted">
              {refunded.length} {refunded.length === 1 ? "item" : "items"} ·{" "}
              {dollars(-refunded.reduce((t, l) => t + Number(l.gross_cents), 0))}
            </span>
          </span>
          <span aria-hidden className="text-muted">›</span>
        </Link>
      )}

      <section className="mb-6 card p-4">
        <h2 className="mb-2 text-base font-bold">
          Checks {r.checks_passed ? "passed" : "failed"}
        </h2>
        <ul className="flex flex-col gap-1 text-sm">
          {r.parsed.checks.map((c) => (
            <li key={c.label} className="flex gap-2">
              <span className={`font-bold ${c.ok ? "text-accent" : "text-danger"}`}>{c.ok ? "✓" : "✗"}</span>
              <span>
                {c.label} <span className="text-muted">· {c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
        {!r.checks_passed && (
          <p className="mt-3 text-sm text-danger">
            The numbers in this file do not add up, so it cannot be counted. Discard it and ask for the report again.
          </p>
        )}
      </section>

      <section id="products" className="mb-6 scroll-mt-28">
        <h2 className="mb-3 text-base font-bold">Products</h2>
        {draft && r.checks_passed && (
          <p className="mb-3 text-sm text-muted">Picking a product saves it. Each name is remembered for next time.</p>
        )}
        <form action={saveMatches}>
          <input type="hidden" name="report" value={r.id} />
          <ul className="overflow-hidden card">
            {groups.map((g, i) => {
              const p = g.product_id ? productById.get(g.product_id) : null;
              const suggestions = draft && !p ? suggestProducts(g.listing_name, products, knownNames) : [];
              const short = g.product_id ? shortBy(g.product_id) : 0;
              return (
                <li key={g.listing_key} className="flex flex-col gap-2 border-b border-line px-4 py-3 last:border-0">
                  {/* A counted report reads as products: the name, its SKU as a tag, and
                      the listing name only when the seller called it something else. A draft
                      leads with the listing name, since that is what is being matched. */}
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      {!draft && p ? (
                        <>
                          <Link href={`/products/${p.id}`} className="font-semibold hover:underline">
                            {p.name}
                          </Link>
                          <span className="ml-2 inline-block rounded-md bg-ground px-1.5 py-0.5 align-middle font-mono text-[11px] text-muted">
                            {p.sku}
                          </span>
                          {sameName(g.listing_name, p.name) ? null : (
                            <span className="mt-0.5 block text-xs text-muted">Listed as “{g.listing_name}”</span>
                          )}
                        </>
                      ) : (
                        <span className="font-medium">{g.listing_name}</span>
                      )}
                    </div>
                    <span className="shrink-0 text-right text-sm tabular-nums">
                      {g.qty ? (
                        <>
                          <span className="block font-semibold">{dollars(g.gross_cents)}</span>
                          <span className="block text-xs text-muted">
                            {g.qty} sold{g.qty > 1 ? ` · avg ${dollars(Math.round(g.gross_cents / g.qty))}` : ""}
                          </span>
                        </>
                      ) : (
                        <>{dollars(g.gross_cents)} on the statement</>
                      )}
                    </span>
                  </div>
                  {draft && (
                    <>
                      <input type="hidden" name={`key_${i}`} value={g.listing_key} />
                      <ProductPicker
                        name={`product_${i}`}
                        products={pickerProducts}
                        value={p?.id ?? null}
                        suggestedIds={suggestions.map((x) => x.id)}
                        submitOnPick
                        invalid
                      />
                    </>
                  )}
                  {p && byPiece(p) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      {draft ? (
                        <label className="flex items-center gap-2">
                          <span className="font-semibold">Bundle size</span>
                          <SaveOnChangeNumber
                            id={`pieces_${i}`}
                            name={`pieces_${i}`}
                            min={1}
                            defaultValue={g.pieces_per_sale}
                            className="min-h-11 w-20 rounded-full border border-line bg-white px-3 text-base"
                          />
                          <span className="text-muted">{p.piece_name}s</span>
                        </label>
                      ) : null}
                      {/* "7 × 10-pack = 70 pods · $10.43 per pack": the product and SKU are already on the row above. */}
                      <span className={draft ? "w-full text-muted" : "text-xs text-muted"}>{bundleLine(g, p)}</span>
                    </div>
                  )}
                  {draft && p && short > 0 && (
                    <p className="text-sm text-danger">
                      Only {pieces(onHand.get(p.id) ?? 0, p)} processed on hand at {warehouseLabel(r)}. Counting this
                      leaves it at {-short}. It will still be counted.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {draft && r.checks_passed && (
            <div className="mt-3">
              <Button tone={allMatched ? "plain" : "primary"}>Save products</Button>
            </div>
          )}
        </form>
      </section>

      {draft && (
        <section className="mb-8 flex flex-col gap-3 card p-4 sm:flex-row sm:items-center">
          {r.checks_passed && allMatched ? (
            <form action={confirmReport} className="flex-1">
              <input type="hidden" name="report" value={r.id} />
              <p className="mb-3 text-sm">
                {dupes.size > 0 && (
                  <span className="text-danger">{dupes.size} orders were already counted in an earlier report and will be skipped. </span>
                )}
                Counting takes{" "}
                {[...willSell.entries()]
                  .map(([id, n]) => {
                    const p = productById.get(id);
                    return `${p ? pieces(n, p) : n} of ${p?.sku ?? "?"}`;
                  })
                  .join(", ")}{" "}
                off {warehouseLabel(r)}.
              </p>
              <Button>Confirm and count these sales</Button>
            </form>
          ) : (
            <p className="flex-1 text-sm text-muted">
              {r.checks_passed ? "Pick a product for every name and save, then confirm." : "This report cannot be counted."}
            </p>
          )}
          <form action={discardReport}>
            <input type="hidden" name="report" value={r.id} />
            <Button tone="danger">Discard</Button>
          </form>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-base font-bold">Orders ({lines.length})</h2>
        <div className="overflow-x-auto card">
          <table className="w-full min-w-[1000px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Order</th>
                <th className="px-3 py-2">Channel</th>
                <th className="px-3 py-2">Listed as</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2 text-right">Sold</th>
                <th className="px-3 py-2 text-right">Supplier</th>
                <th className="px-3 py-2 text-right">Seller</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const dupe = l.status === "duplicate" || dupes.has(l.id);
                return (
                  <tr key={l.id} className={`border-b border-line last:border-0 ${dupe ? "text-muted line-through" : ""}`}>
                    <td className="px-3 py-2 tabular-nums">{i + 1}</td>
                    <td className="whitespace-nowrap px-3 py-2">{l.sold_on ? formatDate(l.sold_on) : ""}</td>
                    <td className="px-3 py-2 font-mono text-xs">
                      {l.order_id}
                      {l.order_id_truncated ? "…" : ""}
                    </td>
                    <td className="px-3 py-2">{l.channel ? CHANNEL[l.channel] : <span className="text-muted">Not stated</span>}</td>
                    <td className="min-w-64 px-3 py-2">
                      {l.listing_name}
                      {l.sku && <span className="block font-mono text-xs text-muted">{l.sku}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {l.qty}
                      {(() => {
                        const lp = l.product_id ? productById.get(l.product_id) : null;
                        return lp && byPiece(lp) ? (
                          <span className="block text-xs text-muted">{bundle(l.pieces_per_sale)}</span>
                        ) : null;
                      })()}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{dollars(l.unit_price_cents)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{dollars(l.supplier_share_cents)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{dollars(l.seller_share_cents)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">
          Read by {r.parsed.format} v{r.parsed.formatVersion} · {r.pushed ? `sent by ${softwareOf(r.seller_name)}` : "uploaded"} {when(r.created_at)}
          {!r.pushed && r.who ? ` by ${r.who}` : ""}
          {r.confirmed_at ? ` · counted ${when(r.confirmed_at)}` : ""}
        </p>
      </section>
    </>
  );
}

/** The listing name says nothing new when it is the product's own name in other letters. */
function sameName(listing: string, product: string): boolean {
  const n = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return n(listing) === n(product);
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 card px-3 py-3">
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="mt-1 truncate text-xl font-bold tabular-nums">{value}</div>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-4 rounded-xl bg-accent-soft px-3 py-2 text-sm text-accent">{children}</p>
  );
}
