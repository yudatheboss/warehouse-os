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

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One line on the ledger between the two companies. A payment is money that
 * moved; an expense is anything else that changes what is owed (rent one side
 * covered, a return, a refund, a charge). Either can lower or raise the
 * balance: lowering it is recorded as from the seller to the supplier, the
 * way a wire is, raising it as the other way round. Who is who follows from
 * the companies, never from a pick. Proof (PDF or photo) is optional. Kept
 * forever; an entry made wrong will be voided, not deleted (not built yet).
 */
export async function addEntry(form: FormData): Promise<void> {
  const user = await requireUser();
  const fail = (msg: string): never => redirect("/balance?error=" + encodeURIComponent(msg) + "#add");
  if (form.get("file_pending")) fail("Wait for the proof to finish uploading.");
  const kind = String(form.get("kind") ?? "");
  if (kind !== "payment" && kind !== "expense") fail("Choose payment or expense.");
  const effect = String(form.get("effect") ?? "");
  if (effect !== "lower" && effect !== "raise") fail("Choose whether it lowers or raises the balance.");
  const amount = cents(String(form.get("amount") ?? ""));
  if (!amount) fail("Enter the amount, for example 1,250.00.");
  const on = String(form.get("on") ?? "");
  if (!DATE.test(on)) fail("Pick the date.");
  const from = String(form.get("period_from") ?? "") || null;
  const to = String(form.get("period_to") ?? "") || null;
  if ((from && !DATE.test(from)) || (to && !DATE.test(to))) fail("Pick the dates it covers, or leave both empty.");
  if (from && to && to < from) fail("The period ends before it starts.");
  const reason = String(form.get("reason") ?? "").trim().slice(0, 500);
  if (kind === "expense" && !reason) fail("Say what the expense is for, for example Rent, Boggy Creek.");
  const confirmation = String(form.get("confirmation") ?? "").trim().slice(0, 200);

  const sql = await db();
  const who = await parties(sql, user.company_id);
  if (!who.seller || !who.supplier) fail("Set which company supplies and which sells, on People, first.");
  const [payer, payee] = effect === "lower" ? [who.seller!, who.supplier!] : [who.supplier!, who.seller!];

  let problem: string | null = null;
  try {
    await sql.begin(async (tx) => {
      const [w] = await tx<{ id: number }[]>`
        INSERT INTO wires (from_company_id, to_company_id, amount_cents, sent_on, confirmation, kind, reason, period_from, period_to, created_by)
        VALUES (${payer.id}, ${payee.id}, ${amount}, ${on}, ${confirmation}, ${kind}, ${reason}, ${from}, ${to ?? from}, ${user.id})
        RETURNING id
      `;
      await attachUploadedFile(tx, form, { type: "wire", id: w.id }, user.id);
      await logActivity(tx, {
        userId: user.id,
        entity: "wire",
        entityId: w.id,
        action: "created",
        after: { kind, from: payer.name, to: payee.name, amount_cents: amount, on, period_from: from, period_to: to ?? from, reason, confirmation },
      });
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) fail(problem);
  revalidatePath("/balance");
  redirect("/balance?added=" + kind);
}
