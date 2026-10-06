"use client";

import { useState, type InputHTMLAttributes } from "react";

/** Keeps digits and one decimal point with at most two places. Anything else typed or pasted is dropped. */
export function cleanMoney(raw: string): string {
  const s = raw.replace(/[^0-9.]/g, "");
  const dot = s.indexOf(".");
  if (dot === -1) return s;
  return s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "").slice(0, 2);
}

/** A dollar amount box that only takes numbers. */
export function MoneyInput({ defaultValue = "", ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & { defaultValue?: string }) {
  const [value, setValue] = useState(cleanMoney(String(defaultValue)));
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      pattern="[0-9]*\.?[0-9]{0,2}"
      value={value}
      onChange={(e) => setValue(cleanMoney(e.target.value))}
    />
  );
}
