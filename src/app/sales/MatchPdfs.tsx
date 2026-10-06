"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { attachFile, matchFiles } from "../files/actions";
import { uploadFile } from "../files/FileUpload";

async function sha256(f: File): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const OK = /\.(pdf|png|jpe?g|webp|heic)$/i;

/**
 * Drop a whole folder of documents. Each file finds its own report, delivery
 * or payment (see matchFiles) and is attached there. Anything that matches
 * nothing is left alone and listed.
 */
export function MatchPdfs({ missing }: { missing: number }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<{ attached: number; unmatched: string[]; failed: string[] } | null>(null);
  const [over, setOver] = useState(false);

  async function run(files: File[]) {
    const docs = files.filter((f) => OK.test(f.name));
    if (!docs.length) return;
    setResult(null);
    setBusy(`Reading ${docs.length} files`);
    const items: { sha: string; name: string }[] = [];
    for (const f of docs) items.push({ sha: await sha256(f), name: f.name });
    const matches = await matchFiles(items);
    const reportsDone = new Set<number>();
    const todo = docs.map((f, i) => ({ f, m: matches[i] })).filter((x) => x.m);
    let attached = 0;
    const failed: string[] = [];
    for (const { f, m } of todo) {
      if (!m) continue;
      // One PDF per report; a delivery or payment may carry several files.
      if (m.owner === "sales_report") {
        if (reportsDone.has(m.id)) continue;
        reportsDone.add(m.id);
      }
      setBusy(`Attaching ${attached + failed.length + 1} of ${todo.length}`);
      const up = await uploadFile(f);
      const done = up.ok ? await attachFile(m.owner, m.id, up.file) : up;
      if (done.ok) attached++;
      else failed.push(f.name);
    }
    setBusy("");
    setResult({ attached, unmatched: docs.filter((_, i) => !matches[i]).map((f) => f.name), failed });
    router.refresh();
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        run([...e.dataTransfer.files]);
      }}
      className={`card mb-4 border-2 border-dashed p-5 text-center transition-colors ${over ? "border-accent bg-accent-soft" : "border-line"}`}
    >
      <input
        ref={input}
        type="file"
        multiple
        accept="application/pdf,image/*"
        className="hidden"
        onChange={(e) => run([...(e.target.files ?? [])])}
      />
      {busy ? (
        <p className="text-sm font-semibold">{busy}…</p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-semibold">
              {missing} {missing === 1 ? "record has" : "records have"} no PDF.
            </span>{" "}
            <span className="text-muted">Drop all your PDFs here at once. Each one goes to its own report, order or payment.</span>
          </p>
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="press mt-3 min-h-11 rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink/85"
          >
            Choose files
          </button>
        </>
      )}
      {result && (
        <div className="mt-3 text-sm">
          <p className="font-semibold text-accent">{result.attached} attached.</p>
          {result.failed.length > 0 && <p className="text-danger">Failed: {result.failed.join(", ")}.</p>}
          {result.unmatched.length > 0 && (
            <details className="mt-1 text-muted">
              <summary className="cursor-pointer">{result.unmatched.length} matched nothing that needs a file</summary>
              <ul className="mt-1 text-left text-xs">
                {result.unmatched.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
