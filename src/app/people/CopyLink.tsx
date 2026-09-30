"use client";

import { useSyncExternalStore, useState } from "react";

const noop = () => () => {};

/**
 * The link, with Share (opens WhatsApp, Messages and the rest on a phone) and
 * Copy. This is how invites reach people while the app sends no email.
 */
export function CopyLink({ url, name }: { url: string; name: string }) {
  const [copied, setCopied] = useState(false);
  // navigator.share exists on phones and some desktop browsers only.
  const canShare = useSyncExternalStore(
    noop,
    () => typeof navigator !== "undefined" && typeof navigator.share === "function",
    () => false,
  );
  const message = `Hi ${name}, here is your link to set up Warehouse OS: ${url}`;

  return (
    <div className="flex flex-col gap-2">
      <input
        id="invite-link"
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="min-h-11 min-w-0 rounded-md border border-line bg-white px-3 font-mono text-xs"
      />
      <div className="flex gap-2">
        {canShare && (
          <button
            type="button"
            onClick={() => navigator.share({ text: message }).catch(() => {})}
            className="min-h-11 flex-1 rounded-md bg-accent px-4 text-sm font-semibold text-white hover:bg-accent/90"
          >
            Share
          </button>
        )}
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(message);
              setCopied(true);
            } catch {
              (document.getElementById("invite-link") as HTMLInputElement | null)?.select();
            }
          }}
          className={`min-h-11 flex-1 rounded-md px-4 text-sm font-semibold ${
            canShare ? "border border-line bg-white hover:bg-ground" : "bg-accent text-white hover:bg-accent/90"
          }`}
        >
          {copied ? "Copied" : "Copy message"}
        </button>
      </div>
    </div>
  );
}
