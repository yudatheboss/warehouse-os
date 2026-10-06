import { redirect } from "next/navigation";
import { hasAnyUser } from "@/lib/auth";
import { ErrorNote, Field, Button } from "../ui";
import { createFirstAdmin } from "./actions";

/**
 * Shown exactly once: when nobody has an account yet. The first person becomes
 * the admin and adds everyone else from the People page.
 */
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await hasAnyUser()) redirect("/login");
  const { error } = await searchParams;

  return (
    <div className="mx-auto mt-16 max-w-sm">
      <h1 className="mb-1 text-3xl font-extrabold tracking-tight">Set up Warehouse OS</h1>
      <p className="mb-8 text-sm text-muted">Create the first account. It will be the admin.</p>
      <ErrorNote message={error} />
      <form action={createFirstAdmin} className="flex flex-col gap-4">
        <Field label="Your name" name="name" required autoComplete="name" />
        <Field label="Company" name="company" required defaultValue="Acme Supply" />
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Your company is the</span>
          <select id="company_role" name="company_role" defaultValue="supplier" className="min-h-11 rounded-full border border-line bg-white px-3 text-base">
            <option value="supplier">Supplier</option>
            <option value="seller">Seller</option>
          </select>
        </label>
        <Field label="Email" name="email" type="email" required autoComplete="email" />
        <Field label="Password" name="password" type="password" required autoComplete="new-password" />
        <Button>Create account</Button>
      </form>
    </div>
  );
}
