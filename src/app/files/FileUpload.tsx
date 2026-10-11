"use client";

import { useState } from "react";
import { prepareUpload } from "./actions";
import { Label, LabelText } from "@/components/ui/input";

export type Uploaded = { path: string; name: string; size: number; type: string };

/** Sends one file straight to storage and says where it landed. */
export async function uploadFile(f: File): Promise<{ ok: true; file: Uploaded } | { ok: false; error: string }> {
  const target = await prepareUpload(f.name, f.size);
  if (!target.ok) return target;
  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", f);
  const res = await fetch(target.url, { method: "PUT", body, headers: { "x-upsert": "false" } }).catch(() => null);
  if (!res || !res.ok) return { ok: false, error: "The upload failed. Try again." };
  return { ok: true, file: { path: target.path, name: f.name, size: f.size, type: f.type } };
}

/** Uploads a chosen file straight to storage. Shared by every file picker. */
export function useUpload() {
  const [state, setState] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<Uploaded | null>(null);

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setFile(null);
    if (!f) {
      setState("idle");
      return;
    }
    setState("uploading");
    setMessage(`Uploading ${f.name}`);
    const up = await uploadFile(f);
    if (!up.ok) {
      setState("error");
      setMessage(up.error);
      return;
    }
    setFile(up.file);
    setState("done");
    setMessage(`${f.name} uploaded.`);
  }

  return { state, message, file, onChange };
}

/** The hidden fields a form needs to record an uploaded file. */
export function UploadedFields({ file }: { file: Uploaded }) {
  return (
    <>
      <input type="hidden" name="file_path" value={file.path} />
      <input type="hidden" name="file_name" value={file.name} />
      <input type="hidden" name="file_size" value={file.size} />
      <input type="hidden" name="file_type" value={file.type} />
    </>
  );
}

/**
 * A file picker that uploads as soon as a file is chosen, then puts what the
 * form needs to record it into hidden fields. The surrounding form never
 * carries the file itself.
 */
export function FileUpload({ label = "Manifest PDF (optional)" }: { label?: string }) {
  const { state, message, file, onChange } = useUpload();

  return (
    <Label>
      <LabelText>{label}</LabelText>
      <input id="upload" type="file" accept="application/pdf,image/*" onChange={onChange} className="text-sm text-muted file:mr-3 file:rounded-full file:border-0 file:bg-ground file:px-4 file:py-2 file:text-sm file:font-semibold file:text-ink hover:file:bg-line" />
      {state !== "idle" && (
        <span className={state === "error" ? "text-danger" : state === "done" ? "text-accent" : "text-muted"}>
          {message}
        </span>
      )}
      {file && <UploadedFields file={file} />}
      {state === "uploading" && <input type="hidden" name="file_pending" value="1" />}
    </Label>
  );
}
