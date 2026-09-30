"use server";

import { redirect } from "next/navigation";
import { checkPassword, startSession } from "@/lib/auth";

export async function signIn(form: FormData): Promise<void> {
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  const userId = await checkPassword(email, password);
  if (!userId) {
    redirect("/login?error=" + encodeURIComponent("That email and password do not match."));
  }
  await startSession(userId);
  redirect("/");
}
