"use client";

import { useState } from "react";
import type { Company } from "@/lib/companies";

const SELECT = "min-h-11 rounded-full border border-line bg-white px-3 text-base";

/** A person's company: one already here, or a new one with its role. */
export function CompanyField({ companies }: { companies: Company[] }) {
  const [value, setValue] = useState(companies.length ? String(companies[0].id) : "new");
  return (
    <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row">
      <label className="flex flex-1 flex-col gap-1 text-sm">
        <span className="font-semibold">Company</span>
        <select id="company_id" name="company_id" value={value} onChange={(e) => setValue(e.target.value)} className={SELECT}>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.role ? ` (${c.role})` : ""}
            </option>
          ))}
          <option value="new">A new company…</option>
        </select>
      </label>
      {value === "new" && (
        <>
          <label className="flex flex-1 flex-col gap-1 text-sm">
            <span className="font-semibold">New company name</span>
            <input id="company_name" name="company_name" required className={SELECT} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">It is the</span>
            <select id="company_role" name="company_role" defaultValue="seller" className={SELECT}>
              <option value="supplier">Supplier</option>
              <option value="seller">Seller</option>
            </select>
          </label>
        </>
      )}
    </div>
  );
}

/** A company's role on People. Saves as soon as it changes. */
export function RoleSelect({ id, role }: { id: number; role: string | null }) {
  return (
    <select
      name="role"
      defaultValue={role ?? ""}
      aria-label="Role"
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
      className={SELECT}
      data-company={id}
    >
      {!role && <option value="">Not set</option>}
      <option value="supplier">Supplier</option>
      <option value="seller">Seller</option>
    </select>
  );
}
