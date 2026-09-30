import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { MIN_PASSWORD } from "@/lib/rules";
import { PageTitle, ErrorNote, Field, Button } from "../ui";
import { addPerson, setPersonArchived } from "./actions";

type Person = {
  id: number;
  name: string;
  email: string;
  company: string;
  role: string;
  archived_at: Date | null;
};

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; added?: string }>;
}) {
  const me = await requireAdmin();
  const { error, added } = await searchParams;
  const sql = await db();
  const people = await sql<Person[]>`
    SELECT id, name, email, company, role, archived_at FROM users
    ORDER BY archived_at IS NOT NULL, company, name
  `;

  return (
    <>
      <PageTitle sub="Everyone who can sign in, from both companies.">People</PageTitle>
      <ErrorNote message={error} />
      {added && (
        <p className="mb-4 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent">
          Added. Send them their email and password.
        </p>
      )}

      <div className="mb-8 overflow-hidden rounded-lg border border-line bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Company</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id} className={`border-b border-line last:border-0 ${p.archived_at ? "opacity-60" : ""}`}>
                <td className="px-4 py-3 font-medium">{p.name}</td>
                <td className="px-4 py-3">{p.company}</td>
                <td className="px-4 py-3">{p.email}</td>
                <td className="px-4 py-3">{p.archived_at ? "Archived" : p.role === "admin" ? "Admin" : "Member"}</td>
                <td className="px-4 py-3 text-right">
                  {p.id !== me.id && (
                    <form action={setPersonArchived}>
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="archive" value={p.archived_at ? "0" : "1"} />
                      <button className="font-semibold text-accent hover:underline">
                        {p.archived_at ? "Restore" : "Archive"}
                      </button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-1 text-base font-bold">Add a person</h2>
        <p className="mb-4 text-sm text-muted">
          Pick a password of at least {MIN_PASSWORD} characters and send it to them.
        </p>
        <form action={addPerson} className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name" required />
          <Field label="Company" name="company" required placeholder="Acme Resale" />
          <Field label="Email" name="email" type="email" required />
          <Field label="Password" name="password" type="text" required autoComplete="off" />
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Role</span>
            <select
              id="role"
              name="role"
              defaultValue="member"
              className="min-h-11 rounded-md border border-line bg-white px-3 text-base"
            >
              <option value="member">Member</option>
              <option value="admin">Admin: can also add people</option>
            </select>
          </label>
          <div className="flex items-end">
            <Button>Add person</Button>
          </div>
        </form>
      </section>
    </>
  );
}
