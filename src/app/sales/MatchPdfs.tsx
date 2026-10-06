"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { attachFile, reportsByFingerprint } from "../files/actions";
import { uploadFile } from "../files/FileUpload";

async function sha256(f: File): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Drop a pile of report PDFs. Each one is matched to the report that was read
 * from it, by the file's fingerprint, and attached there. Anything that
 * matches no report without a PDF is left alone.
 */
export function MatchPdfs({ missing }: { missing: number }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<{ attached: number; skipped: number; failed: string[] } | null>(null);
  const [over, setOver] = useState(false);

  async function run(files: File[]) {
    const pdfs = files.filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (!pdfs.length) return;
    setResult(null);
    setBusy(`Reading ${pdfs.length} files`);
    const shas: string[] = [];
    for (const f of pdfs) shas.push(await sha256(f));
    const match = await reportsByFingerprint(shas);
    let attached = 0;
    const failed: string[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < pdfs.length; i++) {
      const id = match[shas[i]];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      setBusy(`Attaching ${attached + 1} of ${Object.keys(match).length}`);
      const up = await uploadFile(pdfs[i]);
      const done = up.ok ? await attachFile("sales_report", id, up.file) : up;
      if (done.ok) attached++;
      else failed.push(pdfs[i].name);
    }
    setBusy("");
    setResult({ attached, skipped: pdfs.length - attached - failed.length, failed });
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
      <input ref={input} type="file" multiple accept="application/pdf" className="hidden" onChange={(e) => run([...(e.target.files ?? [])])} />
      {busy ? (
        <p className="text-sm font-semibold">{busy}…</p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-semibold">{missing} {missing === 1 ? "report has" : "reports have"} no PDF.</span>{" "}
            <span className="text-muted">Drop the report PDFs here and each one goes to its report.</span>
          </p>
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="press mt-3 min-h-11 rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink/85"
          >
            Choose PDFs
          </button>
        </>
      )}
      {result && (
        <p className="mt-3 text-sm">
          <span className="font-semibold text-accent">{result.attached} attached.</span>
          {result.skipped > 0 && <span className="text-muted"> {result.skipped} matched no report that needs one.</span>}
          {result.failed.length > 0 && <span className="text-danger"> Failed: {result.failed.join(", ")}.</span>}
        </p>
      )}
    </div>
  );
}
