"use client";

import { useState } from "react";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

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
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button>Download</Button>
      </SheetTrigger>

      <SheetContent title="Download data">
                <div className="overflow-y-auto overflow-x-hidden p-5 pb-8 sm:p-6">
                  <div className="mb-1 flex items-center justify-between">
                    <h2 className="text-lg font-semibold">Download data</h2>
                    <SheetClose asChild>
                      <Button variant="ghost" size="sm">
                        Close
                      </Button>
                    </SheetClose>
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

                  <Button size="lg" className="mt-5 w-full" disabled={picked.size === 0 || busy} onClick={download}>
                    {busy ? "Preparing your download…" : picked.size === 0 ? "Pick something" : everything ? "Download everything" : `Download ${picked.size} of ${groups.length}`}
                  </Button>
                </div>
      </SheetContent>
    </Sheet>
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
