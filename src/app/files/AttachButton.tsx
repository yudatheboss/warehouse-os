"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { attachFile } from "./actions";
import { uploadFile } from "./FileUpload";
import { Button } from "@/components/ui/button";

/** A small button that attaches a PDF or photo to something already saved. */
export function AttachButton({ owner, id, label = "Attach PDF" }: { owner: "sales_report" | "delivery" | "wire" | "wire_receipt"; id: number; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [error, setError] = useState("");

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setState("busy");
    const up = await uploadFile(f);
    const done = up.ok ? await attachFile(owner, id, up.file) : up;
    if (!done.ok) {
      setState("error");
      setError(done.error);
      return;
    }
    setState("idle");
    router.refresh();
  }

  return (
    <span className="inline-flex items-center gap-2">
      <input ref={input} type="file" accept="application/pdf,image/*" onChange={onPick} className="hidden" />
      <Button
        type="button"
        variant="link"
        disabled={state === "busy"}
        onClick={() => input.current?.click()}
        className="min-h-0 text-[length:inherit] disabled:text-muted disabled:no-underline"
      >
        {state === "busy" ? "Attaching…" : label}
      </Button>
      {state === "error" && <span className="text-danger">{error}</span>}
    </span>
  );
}
