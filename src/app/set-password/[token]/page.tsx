import Link from "next/link";
import { db } from "@/lib/db";
import { findUsableLink } from "@/lib/password-links";
import { MIN_PASSWORD } from "@/lib/rules";
import { ErrorNote, Field, Button } from "../../ui";
import { setPassword } from "../actions";

/** Where an invite or reset link lands. No sign-in needed: the link is the proof. */
export default async function SetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const sql = await db();
  const link = await findUsableLink(sql, token);

  if (!link) {
    return (
      <div className="mx-auto mt-16 max-w-sm">
        <h1 className="mb-2 text-2xl font-bold tracking-tight sm:text-3xl">This link no longer works</h1>
        <p className="mb-6 text-sm text-muted">
          It was already used, it expired, or a newer one was sent. Ask an admin for a new link, or use Forgot
          password on the sign-in page.
        </p>
        <Link href="/login" className="font-semibold text-accent hover:underline">
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-16 max-w-sm">
      <h1 className="mb-1 text-3xl font-extrabold tracking-tight">
        {link.purpose === "invite" ? `Welcome, ${link.name}` : "Choose a new password"}
      </h1>
      <p className="mb-8 text-sm text-muted">
        {link.purpose === "invite" ? "Choose a password to finish setting up your account." : link.email}
      </p>
      <ErrorNote message={error} />
      <form action={setPassword} className="flex flex-col gap-4">
        <input type="hidden" name="token" value={token} />
        <p className="text-sm">
          <span className="font-semibold">Email</span> {link.email}
        </p>
        <Field label={`Password (at least ${MIN_PASSWORD} characters)`} name="password" type="password" required autoComplete="new-password" />
        <Field label="Password again" name="confirm" type="password" required autoComplete="new-password" />
        <Button>Save password and sign in</Button>
      </form>
    </div>
  );
}
