"use client";

import { useState } from "react";
import { makeInboxKey, turnOffInboxKey } from "./inbox-actions";

export type KeyRow = { id: number; name: string; created: string; lastUsed: string | null };

/**
 * Automatic reports: keys that let the seller's software send a sales report
 * straight into this warehouse. A new key is shown once, with the address to
 * send to.
 */
export function InboxKeys({ warehouse, keys }: { warehouse: number; keys: KeyRow[] }) {
  const [made, setMade] = useState<{ key: string; url: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");

  async function make() {
    setBusy(true);
    setError("");
    const r = await makeInboxKey(warehouse, name);
    setBusy(false);
    if (r.ok) {
      setMade({ key: r.key, url: r.url });
      setName("");
    } else setError(r.error);
  }

  return (
    <section className="card mt-6 p-5">
      <h2 className="text-base font-bold">Automatic reports</h2>
      <p className="mb-4 text-sm text-muted">
        The seller&apos;s software can send each sales report here when it is exported. It waits for review like an upload.
      </p>

      {made && (
        <div className="mb-4 rounded-2xl bg-accent-soft p-4 text-sm">
          <p className="mb-2 font-semibold text-accent">Give these two to the seller&apos;s developer. The key is shown only now.</p>
          <Copy label="Address" value={made.url} />
          <Copy label="Key" value={made.key} />
        </div>
      )}

      {keys.length > 0 && (
        <ul className="mb-4 overflow-hidden rounded-2xl border border-line">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-0">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{k.name}</span>
                <span className="block text-xs text-muted">
                  Made {k.created} · {k.lastUsed ? `last report ${k.lastUsed}` : "nothing sent yet"}
                </span>
              </span>
              <form action={turnOffInboxKey}>
                <input type="hidden" name="id" value={k.id} />
                <input type="hidden" name="warehouse" value={warehouse} />
                <button className="rounded-full px-3 py-1.5 text-sm font-semibold text-danger hover:bg-ground">Turn off</button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Who it is for, e.g. the seller's software"
          className="min-h-11 min-w-0 flex-1 rounded-full border border-line bg-white px-4 text-base outline-none focus:border-ink"
        />
        <button
          type="button"
          onClick={make}
          disabled={busy}
          className="press min-h-11 rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink/85 disabled:opacity-50"
        >
          {busy ? "Making…" : "Make a key"}
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </section>
  );
}

function Copy({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mb-2 flex min-w-0 items-center gap-2">
      <span className="w-16 shrink-0 text-xs font-semibold text-muted">{label}</span>
      <input
        readOnly
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        className="min-h-10 min-w-0 flex-1 rounded-full border border-line bg-white px-3 font-mono text-xs"
      />
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true))}
        className="shrink-0 rounded-full bg-ink px-3 py-2 text-xs font-semibold text-white hover:bg-ink/85"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
