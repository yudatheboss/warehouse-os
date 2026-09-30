import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, hasAnyUser } from "@/lib/auth";
import { ErrorNote, Field, Button } from "../ui";
import { signIn } from "./actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!(await hasAnyUser())) redirect("/setup");
  if (await currentUser()) redirect("/");
  const { error } = await searchParams;

  return (
    <div className="mx-auto mt-16 max-w-sm">
      <h1 className="mb-1 text-3xl font-extrabold tracking-tight">Warehouse OS</h1>
      <p className="mb-8 text-sm text-muted">Sign in to continue.</p>
      <ErrorNote message={error} />
      <form action={signIn} className="flex flex-col gap-4">
        <Field label="Email" name="email" type="email" required autoComplete="email" />
        <Field label="Password" name="password" type="password" required autoComplete="current-password" />
        <Button>Sign in</Button>
      </form>
      <p className="mt-6 text-sm">
        <Link href="/forgot" className="font-semibold text-accent hover:underline">
          Forgot password?
        </Link>
      </p>
    </div>
  );
}
