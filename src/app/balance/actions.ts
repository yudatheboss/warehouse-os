"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db, logActivity } from "@/lib/db";
import { attachUploadedFile } from "@/lib/files";
import { parties } from "@/lib/companies";

/** "1,234.56" or "$1234" to cents; null when it is not an amount. */
function cents(text: string): number | null {
  const t = text.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/**
 * A wire from the seller to the supplier: its PDF and what it says. Who sent
 * it and who got it follow from the companies, never from a pick. Kept
 * forever; a wire entered wrong is voided, not deleted (not built yet).
 */
export async function recordWire(form: FormData): Promise<void> {
  const user = await requireUser();
  const fail = (msg: string): never => redirect("/balance?error=" + encodeURIComponent(msg));
  if (form.get("file_pending")) fail("Wait for the PDF to finish uploading.");
  if (!form.get("file_path")) fail("Add the wire PDF.");
  const amount = cents(String(form.get("amount") ?? ""));
  if (!amount) fail("Enter the amount, for example 1,250.00.");
  const sentOn = String(form.get("sent_on") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sentOn)) fail("Pick the date of the wire.");
  const confirmation = String(form.get("confirmation") ?? "").trim().slice(0, 200);

  const sql = await db();
  const who = await parties(sql, user.company_id);
  if (!who.seller || !who.supplier) fail("Set which company supplies and which sells, on People, first.");

  let problem: string | null = null;
  try {
    await sql.begin(async (tx) => {
      const [w] = await tx<{ id: number }[]>`
        INSERT INTO wires (from_company_id, to_company_id, amount_cents, sent_on, confirmation, created_by)
        VALUES (${who.seller!.id}, ${who.supplier!.id}, ${amount}, ${sentOn}, ${confirmation}, ${user.id})
        RETURNING id
      `;
      await attachUploadedFile(tx, form, { type: "wire", id: w.id }, user.id);
      await logActivity(tx, {
        userId: user.id,
        entity: "wire",
        entityId: w.id,
        action: "created",
        after: { from: who.seller!.name, to: who.supplier!.name, amount_cents: amount, sent_on: sentOn, confirmation },
      });
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) fail(problem);
  revalidatePath("/balance");
  redirect("/balance?wired=1");
}
