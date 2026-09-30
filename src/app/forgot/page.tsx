import Link from "next/link";
import { mailConfigured } from "@/lib/email";
import { Field, Button } from "../ui";
import { requestReset } from "./actions";

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  const emailOn = mailConfigured();

  return (
    <div className="mx-auto mt-16 max-w-sm">
      <h1 className="mb-1 text-3xl font-extrabold tracking-tight">Forgot password</h1>
      {!emailOn ? (
        <p className="mb-6 text-sm text-muted">Ask an admin to send you a password reset link from the People page.</p>
      ) : sent ? (
        <p className="mb-6 text-sm text-muted">
          If that email has an account, a link to choose a new password is on its way. It expires in 1 hour.
        </p>
      ) : (
        <>
          <p className="mb-8 text-sm text-muted">Enter your email and we will send you a link to choose a new password.</p>
          <form action={requestReset} className="mb-6 flex flex-col gap-4">
            <Field label="Email" name="email" type="email" required autoComplete="email" />
            <Button>Send link</Button>
          </form>
        </>
      )}
      <Link href="/login" className="text-sm font-semibold text-accent hover:underline">
        Back to sign in
      </Link>
    </div>
  );
}
