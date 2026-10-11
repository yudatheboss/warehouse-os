"use client";

import { useSyncExternalStore, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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
      <Input
        id="invite-link"
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="font-mono text-xs"
      />
      <div className="flex gap-2">
        {canShare && (
          <Button type="button" onClick={() => navigator.share({ text: message }).catch(() => {})} className="flex-1">
            Share
          </Button>
        )}
        <Button
          type="button"
          variant={canShare ? "outline" : "default"}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(message);
              setCopied(true);
            } catch {
              (document.getElementById("invite-link") as HTMLInputElement | null)?.select();
            }
          }}
          className="flex-1"
        >
          {copied ? "Copied" : "Copy message"}
        </Button>
      </div>
    </div>
  );
}
