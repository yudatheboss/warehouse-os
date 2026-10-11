import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { mailConfigured } from "@/lib/email";
import { linkPath, siteUrl } from "@/lib/password-links";
import { ErrorNote, when } from "../ui";
import { addPerson, sendPasswordLink, setPersonArchived } from "./actions";
import { listBackups } from "@/lib/storage";
import { backupTime } from "@/lib/backup";
import { companies } from "@/lib/companies";
import { exportTables, GROUP_KEYS, GROUPS } from "@/lib/export";
import { CopyLink } from "./CopyLink";
import { DownloadPicker, type PickerGroup } from "./DownloadPicker";

type Person = {
  id: number;
  name: string;
  email: string;
  company_id: number | null;
  role: string;
  invited: boolean;
  archived_at: Date | null;
};

const ROLE = { supplier: "Supplier", seller: "Seller" } as const;
const INPUT = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-white px-3 text-base";

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; link?: string; who?: string; sent?: string; kind?: string }>;
}) {
  const me = await requireAdmin();
  const { error, link, who, sent, kind } = await searchParams;
  const sql = await db();
  const people = await sql<Person[]>`
    SELECT id, name, email, company_id, role, password_hash IS NULL AS invited, archived_at FROM users
    ORDER BY archived_at IS NOT NULL, lower(name)
  `;
  // Supplier first, then seller, then any company without a role.
  const firms = (await companies(sql)).sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name));
  const loose = people.filter((p) => !firms.some((c) => c.id === p.company_id));

  const backups = await listBackups().catch(() => null);
  const latestAt = backups?.[0] ? backupTime(backups[0].name) : null;
  // How much each download group holds. One query at a time.
  const pickerGroups: PickerGroup[] = [];
  for (const g of GROUP_KEYS) {
    let rows = 0;
    for (const t of await exportTables(sql, [g])) {
      const [r] = await sql.unsafe(`SELECT count(*)::int AS n FROM "${t.replace(/"/g, '""')}"`);
      rows += Number(r.n);
    }
    pickerGroups.push({
      key: g,
      label: GROUPS[g].label,
      hint: GROUPS[g].hint,
      count: g === "files" ? `${rows.toLocaleString()} ${rows === 1 ? "file" : "files"}` : `${rows.toLocaleString()} rows`,
    });
  }

  const emailOn = mailConfigured();
  const url = link ? (await siteUrl()) + linkPath(link) : "";

  return (
    <>
      <h1 className="mb-5 text-2xl font-bold tracking-tight sm:text-3xl">People</h1>
      <ErrorNote message={error} />

      {link && (
        <section className="mb-6 rounded-2xl bg-accent-soft p-4 text-sm">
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

      <div className="mb-6 grid items-start gap-4 lg:grid-cols-2">
        {firms.map((c) => {
          const theirs = people.filter((p) => p.company_id === c.id);
          const active = theirs.filter((p) => !p.archived_at).length;
          return (
            <section key={c.id} className="card">
              <header className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden
                    className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-lg font-bold text-white ${
                      c.role === "supplier" ? "bg-accent" : "bg-ink"
                    }`}
                  >
                    {c.name.slice(0, 1)}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-bold leading-tight">{c.name}</h2>
                    <p className="text-sm text-muted">
                      {active} {active === 1 ? "person" : "people"}
                    </p>
                  </div>
                </div>
                {c.role && (
                  <span
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                      c.role === "supplier" ? "bg-accent-soft text-accent" : "bg-ground text-ink"
                    }`}
                  >
                    {ROLE[c.role]}
                  </span>
                )}
              </header>

              <PeopleList people={theirs} meId={me.id} />

              <details className="group border-t border-line">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-5 text-sm font-semibold text-accent">
                  <span aria-hidden className="text-lg leading-none transition-transform group-open:rotate-45">
                    +
                  </span>
                  Add person
                </summary>
                <form action={addPerson} className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
                  <input type="hidden" name="company_id" value={c.id} />
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-muted">Name</span>
                    <input name="name" required className={INPUT} />
                  </label>
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-muted">Email</span>
                    <input name="email" type="email" required className={INPUT} />
                  </label>
                  <fieldset className="sm:col-span-2">
                    <legend className="mb-1 text-sm text-muted">Can they add people?</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ["member", "No"],
                          ["admin", "Yes"],
                        ] as const
                      ).map(([v, label]) => (
                        <label key={v} className="press cursor-pointer">
                          <input type="radio" name="role" value={v} defaultChecked={v === "member"} className="peer sr-only" />
                          <span className="flex min-h-11 items-center justify-center rounded-xl border-2 border-line text-sm font-semibold peer-checked:border-ink peer-checked:bg-ground peer-focus-visible:ring-2 peer-focus-visible:ring-accent">
                            {label}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <button className="press min-h-11 rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink/85 sm:col-span-2">
                    {emailOn ? "Add and email invite" : "Add and get invite link"}
                  </button>
                </form>
              </details>
            </section>
          );
        })}

        {loose.length > 0 && (
          <section className="card">
            <header className="px-5 pb-3 pt-5">
              <h2 className="text-lg font-bold">No company</h2>
            </header>
            <PeopleList people={loose} meId={me.id} />
          </section>
        )}
      </div>

      <section id="backups" className="card flex scroll-mt-28 items-center justify-between gap-4 p-5">
        <div className="min-w-0">
          <h2 className="text-base font-bold">Backups</h2>
          <p className="text-sm text-muted">
            {backups === null ? "Backups are not set up here." : latestAt ? `Last backup ${when(latestAt)}` : "The first backup runs tonight."}
          </p>
        </div>
        <DownloadPicker groups={pickerGroups} />
      </section>
    </>
  );
}

function rank(role: string | null): number {
  return role === "supplier" ? 0 : role === "seller" ? 1 : 2;
}

function PeopleList({ people, meId }: { people: Person[]; meId: number }) {
  if (!people.length) return <p className="px-5 pb-4 text-sm text-muted">Nobody yet.</p>;
  return (
    <ul>
      {people.map((p) => (
        <li key={p.id} className={`flex items-center gap-3 border-t border-line px-5 py-3 ${p.archived_at ? "opacity-50" : ""}`}>
          <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ground text-sm font-semibold">
            {p.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium leading-tight">
              {p.name}
              {(p.role === "admin" || p.invited || p.archived_at) && (
                <span className="ml-2 text-xs font-semibold text-muted">
                  {p.archived_at ? "Archived" : p.invited ? "Invited" : "Admin"}
                </span>
              )}
            </p>
            <p className="truncate text-sm text-muted">{p.email}</p>
          </div>
          <details className="relative shrink-0">
            <summary
              aria-label={`Options for ${p.name}`}
              className="grid h-10 w-10 cursor-pointer list-none place-items-center rounded-full text-lg text-muted hover:bg-ground"
            >
              ⋯
            </summary>
            <div className="absolute right-0 z-10 mt-1 w-52 overflow-hidden rounded-2xl border border-line bg-white py-1 text-sm shadow-xl">
              {!p.archived_at && (
                <form action={sendPasswordLink}>
                  <input type="hidden" name="id" value={p.id} />
                  <button className="w-full px-4 py-2.5 text-left hover:bg-ground">{p.invited ? "Resend invite" : "Send password reset"}</button>
                </form>
              )}
              {p.id !== meId && (
                <form action={setPersonArchived}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="archive" value={p.archived_at ? "0" : "1"} />
                  <button className="w-full px-4 py-2.5 text-left hover:bg-ground">{p.archived_at ? "Restore" : "Archive"}</button>
                </form>
              )}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}
