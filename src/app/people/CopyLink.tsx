"use client";

import { useState } from "react";

/** The link, selectable, with a Copy button. */
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <input
        id="invite-link"
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-white px-3 font-mono text-xs"
      />
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          } catch {
            (document.getElementById("invite-link") as HTMLInputElement | null)?.select();
          }
        }}
        className="min-h-11 rounded-md bg-accent px-4 text-sm font-semibold text-white hover:bg-accent/90"
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
