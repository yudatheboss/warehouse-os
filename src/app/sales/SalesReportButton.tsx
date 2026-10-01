"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { useUpload, UploadedFields } from "../files/FileUpload";
import { uploadSalesReport } from "./actions";

/**
 * The warehouse page's "Upload sales report" button. Choosing a PDF uploads it
 * and reads it straight away, landing on the report to review. Nothing is
 * counted until the report is confirmed there.
 */
export function SalesReportButton({ warehouse }: { warehouse: number }) {
  const { state, message, file, onChange } = useUpload();
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state === "done" && file) form.current?.requestSubmit();
  }, [state, file]);

  return (
    <form ref={form} action={uploadSalesReport} className="flex flex-1 flex-col sm:flex-none">
      <input type="hidden" name="warehouse" value={warehouse} />
      {file && <UploadedFields file={file} />}
      <Picker busy={state === "uploading"} onChange={onChange} />
      {state === "error" && <span className="mt-1 text-sm text-danger">{message}</span>}
    </form>
  );
}

function Picker({ busy, onChange }: { busy: boolean; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  const { pending } = useFormStatus();
  const working = busy || pending;
  return (
    <label
      className={`flex min-h-11 cursor-pointer items-center justify-center whitespace-nowrap rounded-md bg-accent px-3 text-sm font-semibold text-white hover:bg-accent/90 sm:px-4 ${working ? "pointer-events-none opacity-70" : ""}`}
    >
      {pending ? "Reading the report…" : busy ? "Uploading…" : "Upload sales report"}
      <input id="sales-report" type="file" accept="application/pdf" onChange={onChange} disabled={working} className="sr-only" />
    </label>
  );
}
