"use client";

import { Input } from "@/components/ui/input";

/** Pods per sale: saves when the field is left after a change. */
export function SaveOnChangeNumber(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Input
      {...props}
      type="number"
      inputMode="numeric"
      onChange={(e) => {
        const n = Number(e.currentTarget.value);
        if (Number.isInteger(n) && n >= 1) e.currentTarget.dataset.dirty = "1";
      }}
      onBlur={(e) => {
        if (e.currentTarget.dataset.dirty) e.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
