"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireEditor } from "@/lib/auth";
import { db } from "@/lib/db";
import { attachUploadedFile } from "@/lib/files";

/** Attach a manifest or any other file to a delivery after it was saved. */
export async function addDeliveryFile(form: FormData): Promise<void> {
  const user = await requireEditor();
  const id = Number(form.get("delivery"));
  const back = `/deliveries/${id}`;
  if (form.get("file_pending")) redirect(back + "?error=" + encodeURIComponent("Wait for the file to finish uploading."));
  if (!form.get("file_path")) redirect(back + "?error=" + encodeURIComponent("Choose a file first."));

  const sql = await db();
  let problem: string | null = null;
  try {
    await sql.begin(async (tx) => {
      const [d] = await tx`SELECT id FROM deliveries WHERE id = ${id}`;
      if (!d) throw new Error("That delivery does not exist.");
      await attachUploadedFile(tx, form, { type: "delivery", id }, user.id);
    });
  } catch (e) {
    problem = (e as Error).message;
  }
  if (problem) redirect(back + "?error=" + encodeURIComponent(problem));
  revalidatePath(back);
  redirect(back + "?attached=1");
}
