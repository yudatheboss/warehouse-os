"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db, logActivity } from "@/lib/db";
import { attachUploadedFile } from "@/lib/files";
import { parties } from "@/lib/companies";
import { PURPOSES } from "@/lib/ledger";

/** "1,234.56" or "$1234" to cents; null when it is not an amount. */
function cents(text: string): number | null {
  const t = text.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One line on the ledger between the two companies, recorded as from one
 * company to the other. Money (or value) going from the seller to the
 * supplier lowers what the seller owes; the other way raises it, so the
 * effect is never picked. A Payment is money that moved; anything else (rent
 * one side covered, a return, a refund, shipping) is an expense. Proof (PDF or
 * photo) is optional. Kept forever; an entry made wrong will be voided, not
 * deleted (not built yet).
 */
export async function addEntry(form: FormData): Promise<void> {
  const user = await requireUser();
  const fail = (msg: string): never => redirect("/balance?error=" + encodeURIComponent(msg));
  if (form.get("file_pending")) fail("Wait for the proof to finish uploading.");
  const purpose = String(form.get("purpose") ?? "") as (typeof PURPOSES)[number];
  if (!PURPOSES.includes(purpose)) fail("Choose what it is for.");
  const amount = cents(String(form.get("amount") ?? ""));
  if (!amount) fail("Enter the amount, for example 1,250.00.");
  const on = String(form.get("on") ?? "");
  if (!DATE.test(on)) fail("Pick the date.");
  const from = String(form.get("period_from") ?? "") || null;
  const to = String(form.get("period_to") ?? "") || null;
  if ((from && !DATE.test(from)) || (to && !DATE.test(to))) fail("Pick the dates it covers, or leave both empty.");
  if (from && to && to < from) fail("The period ends before it starts.");
  const note = String(form.get("note") ?? "").trim().slice(0, 500);
  if (purpose === "Other" && !note) fail("Say what it is for.");
  const confirmation = String(form.get("confirmation") ?? "").trim().slice(0, 200);

  const sql = await db();
  const who = await parties(sql, user.company_id);
  if (!who.seller || !who.supplier) fail("Set which company supplies and which sells, on People, first.");
  const both = [who.seller!, who.supplier!];
  const payer = both.find((c) => c.id === Number(form.get("from_company")));
  const payee = both.find((c) => c.id === Number(form.get("to_company")));
  if (!payer || !payee || payer.id === payee.id) fail("Choose who it is from and who it is to.");

  const kind = purpose === "Payment" ? "payment" : "expense";
  const reason = purpose === "Payment" ? note : note ? `${purpose}: ${note}` : purpose;

  let problem: string | null = null;
  try {
    await sql.begin(async (tx) => {
      const [w] = await tx<{ id: number }[]>`
        INSERT INTO wires (from_company_id, to_company_id, amount_cents, sent_on, confirmation, kind, reason, period_from, period_to, created_by)
        VALUES (${payer!.id}, ${payee!.id}, ${amount}, ${on}, ${confirmation}, ${kind}, ${reason}, ${from}, ${to ?? from}, ${user.id})
        RETURNING id
      `;
      await attachUploadedFile(tx, form, { type: "wire", id: w.id }, user.id);
      await logActivity(tx, {
        userId: user.id,
        entity: "wire",
        entityId: w.id,
        action: "created",
        after: { kind, purpose, from: payer!.name, to: payee!.name, amount_cents: amount, on, period_from: from, period_to: to ?? from, reason, confirmation },
      });
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) fail(problem);
  revalidatePath("/balance");
  redirect("/balance?added=1");
}
