import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { mailConfigured } from "@/lib/email";
import { linkPath, siteUrl } from "@/lib/password-links";
import { PageTitle, ErrorNote, Field, Button, when } from "../ui";
import { addPerson, backupNow, sendPasswordLink, setCompanyRole, setPersonArchived } from "./actions";
import { listBackups } from "@/lib/storage";
import { backupTime, KEEP } from "@/lib/backup";
import { CompanyField, RoleSelect } from "./CompanyField";
import { companies } from "@/lib/companies";
import { CopyLink } from "./CopyLink";

type Person = {
  id: number;
  name: string;
  email: string;
  company: string;
  role: string;
  invited: boolean;
  archived_at: Date | null;
};

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; link?: string; who?: string; sent?: string; kind?: string; roles?: string; backedup?: string }>;
}) {
  const me = await requireAdmin();
  const { error, link, who, sent, kind, roles, backedup } = await searchParams;
  const sql = await db();
  const people = await sql<Person[]>`
    SELECT id, name, email, company, role, password_hash IS NULL AS invited, archived_at FROM users
    ORDER BY archived_at IS NOT NULL, company, name
  `;
  const firms = await companies(sql);
  const backups = await listBackups().catch(() => null);
  const latest = backups?.[0];
  const latestAt = latest ? backupTime(latest.name) : null;
  const emailOn = mailConfigured();
  const url = link ? (await siteUrl()) + linkPath(link) : "";

  return (
    <>
      <PageTitle sub="Everyone who can sign in, from both companies.">People</PageTitle>
      <ErrorNote message={error} />

      {link && (
        <section className="mb-6 rounded-lg border border-accent/30 bg-accent-soft p-4 text-sm">
          <p className="mb-3 font-semibold text-accent">
            {sent === "1"
              ? `Emailed ${who} a link to ${kind === "reset" ? "choose a new password" : "set their password"}.`
              : `Text ${who} this link to ${kind === "reset" ? "choose a new password" : "set their password"}.`}
          </p>
          <CopyLink url={url} name={who ?? ""} />
          <p className="mt-2 text-muted">
            It works once and expires in {kind === "reset" ? "1 hour" : "7 days"}. It is shown only now.
          </p>
        </section>
      )}

      <ul className="mb-8 overflow-hidden rounded-lg border border-line bg-white">
        {people.map((p) => (
          <li
            key={p.id}
            className={`flex flex-col gap-2 border-b border-line px-4 py-3 last:border-0 sm:flex-row sm:items-center sm:gap-4 ${
              p.archived_at ? "opacity-60" : ""
            }`}
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {p.name} <span className="text-muted">· {p.company}</span>
              </p>
              <p className="truncate text-sm text-muted">{p.email}</p>
            </div>
            <span className="text-sm font-semibold">
              {p.archived_at ? "Archived" : p.invited ? "Invited" : p.role === "admin" ? "Admin" : "Member"}
            </span>
            <div className="flex gap-4 text-sm">
              {!p.archived_at && (
                <form action={sendPasswordLink}>
                  <input type="hidden" name="id" value={p.id} />
                  <button className="font-semibold text-accent hover:underline">
                    {p.invited ? "Resend invite" : "Password reset link"}
                  </button>
                </form>
              )}
              {p.id !== me.id && (
                <form action={setPersonArchived}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="archive" value={p.archived_at ? "0" : "1"} />
                  <button className="font-semibold text-accent hover:underline">
                    {p.archived_at ? "Restore" : "Archive"}
                  </button>
                </form>
              )}
            </div>
          </li>
        ))}
      </ul>

      <section id="backups" className="mb-6 scroll-mt-28 rounded-lg border border-line bg-white p-4">
        <h2 className="mb-1 text-base font-bold">Backups</h2>
        {backedup && <p className="mb-2 text-sm text-accent">Backup taken.</p>}
        <p className="mb-3 text-sm text-muted">
          {backups === null
            ? "Backups are not set up here."
            : latestAt
              ? `Every table is copied every night and the newest ${KEEP} are kept. Last one: ${when(latestAt)}, ${backups.length} kept.`
              : `Every table is copied every night and the newest ${KEEP} are kept. None taken yet.`}
        </p>
        <div className="flex flex-wrap gap-2">
          <form action={backupNow}>
            <Button tone="plain">Back up now</Button>
          </form>
          {latest && (
            <a
              href={`/api/backup?file=${encodeURIComponent(latest.name)}`}
              className="flex min-h-11 items-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-ground"
            >
              Download the latest
            </a>
          )}
        </div>
      </section>

      <section id="companies" className="mb-6 scroll-mt-28">
        <h2 className="mb-1 text-base font-bold">Companies</h2>
        <p className="mb-3 text-sm text-muted">
          The seller pays the supplier. Reports and wires fill both in from this, so nobody picks them.
        </p>
        {roles && <p className="mb-3 text-sm text-accent">Saved.</p>}
        <ul className="overflow-hidden rounded-lg border border-line bg-white">
          {firms.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-0">
              <span className="font-medium">{c.name}</span>
              <form action={setCompanyRole}>
                <input type="hidden" name="company" value={c.id} />
                <RoleSelect id={c.id} role={c.role} />
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-1 text-base font-bold">Add a person</h2>
        <p className="mb-4 text-sm text-muted">
          {emailOn
            ? "They get an email with a link to choose their own password."
            : "You get a link to text them. They choose their own password."}
        </p>
        <form action={addPerson} className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name" required />
          <CompanyField companies={firms} />
          <Field label="Email" name="email" type="email" required />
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
          <div>
            <Button>{emailOn ? "Add and email invite" : "Add and get invite link"}</Button>
          </div>
        </form>
      </section>
    </>
  );
}
