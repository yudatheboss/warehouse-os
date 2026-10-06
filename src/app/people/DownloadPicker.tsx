"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";

export type PickerGroup = { key: string; label: string; hint: string; count: string };

/** Pick what to download, then download it as one zip. */
export function DownloadPicker({ groups }: { groups: PickerGroup[] }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(groups.map((g) => g.key)));
  const [busy, setBusy] = useState(false);
  const everything = picked.size === groups.length;

  const toggle = (k: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  function download() {
    setBusy(true);
    // A file, not a page: a plain link click lets the browser save it.
    const a = document.createElement("a");
    a.href = `/api/export?g=${[...picked].join(",")}`;
    a.click();
    // The page stays put while the file arrives; let the button work again after a while.
    setTimeout(() => setBusy(false), 15000);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="press flex min-h-11 items-center justify-center rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink/85"
      >
        Download
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
              >
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Download data"
                  className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 shadow-2xl sm:max-w-lg sm:rounded-3xl sm:p-6"
                  initial={{ y: "100%" }}
                  animate={{ y: 0 }}
                  exit={{ y: "100%" }}
                  transition={{ type: "spring", damping: 30, stiffness: 320 }}
                >
                  <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line sm:hidden" />
                  <div className="mb-1 flex items-center justify-between">
                    <h2 className="text-lg font-semibold">Download data</h2>
                    <button type="button" onClick={() => setOpen(false)} className="rounded-full px-3 py-1 text-sm text-muted hover:bg-ground">
                      Close
                    </button>
                  </div>
                  <p className="mb-5 text-sm text-muted">One zip. Spreadsheets for the data, the PDFs as they are, and a note that explains it all.</p>

                  <button
                    type="button"
                    aria-pressed={everything}
                    onClick={() => setPicked(everything ? new Set() : new Set(groups.map((g) => g.key)))}
                    className={`press mb-3 flex w-full items-center justify-between rounded-2xl border-2 px-4 py-4 text-left transition-colors ${
                      everything ? "border-ink bg-ink text-white" : "border-line hover:bg-ground"
                    }`}
                  >
                    <span>
                      <span className="block text-base font-semibold">Everything</span>
                      <span className={`block text-sm ${everything ? "text-white/70" : "text-muted"}`}>The whole database and every PDF</span>
                    </span>
                    <Tick on={everything} light />
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    {groups.map((g) => {
                      const on = picked.has(g.key);
                      return (
                        <button
                          key={g.key}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggle(g.key)}
                          className={`press flex min-h-24 flex-col justify-between rounded-2xl border-2 p-3 text-left transition-colors ${
                            on ? "border-ink bg-ground" : "border-line hover:bg-ground/60"
                          }`}
                        >
                          <span className="flex w-full items-start justify-between gap-2">
                            <span className="font-semibold">{g.label}</span>
                            <Tick on={on} />
                          </span>
                          <span className="text-xs leading-snug text-muted">
                            {g.hint}
                            <span className="block font-medium text-ink/70">{g.count}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={picked.size === 0 || busy}
                    onClick={download}
                    className="press mt-5 flex min-h-12 w-full items-center justify-center rounded-full bg-ink px-6 text-base font-semibold text-white hover:bg-ink/85 disabled:opacity-40"
                  >
                    {busy ? "Preparing your download…" : picked.size === 0 ? "Pick something" : everything ? "Download everything" : `Download ${picked.size} of ${groups.length}`}
                  </button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}

function Tick({ on, light = false }: { on: boolean; light?: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 text-xs font-bold transition-colors ${
        on ? (light ? "border-white bg-white text-ink" : "border-ink bg-ink text-white") : light ? "border-white/40" : "border-line"
      }`}
    >
      {on ? "✓" : ""}
    </span>
  );
}
