"use client";

import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { DayPicker } from "react-day-picker";
import { CalendarDays, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { inputClass } from "./input";
import "react-day-picker/style.css";

const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromIso = (s: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : undefined);

/**
 * A date field with a calendar (react-day-picker in a Radix popover, the
 * shadcn/ui date picker). It posts YYYY-MM-DD under `name`, exactly like the
 * plain date input it replaces, so every form and filter reads it unchanged.
 */
export function DatePicker({
  name,
  defaultValue = "",
  placeholder = "Pick a date",
  required,
  clearable = true,
  id,
  className,
  onChange,
}: {
  name: string;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  clearable?: boolean;
  id?: string;
  className?: string;
  onChange?: (iso: string) => void;
}) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const picked = fromIso(value);
  const set = (v: string) => {
    setValue(v);
    onChange?.(v);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <input type="hidden" name={name} value={value} />
      {/* Keeps the browser's own "required" check working on the hidden value. */}
      {required && <input tabIndex={-1} aria-hidden required value={value} onChange={() => {}} className="pointer-events-none absolute h-0 w-0 opacity-0" />}
      <div className={cn("relative", className)}>
        <Popover.Trigger asChild>
          <button id={id} type="button" className={cn(inputClass, "flex items-center gap-2 text-left", !picked && "text-muted")}>
            <CalendarDays aria-hidden className="h-4 w-4 shrink-0 text-muted" />
            <span className="min-w-0 flex-1 truncate">
              {picked ? picked.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : placeholder}
            </span>
          </button>
        </Popover.Trigger>
        {clearable && picked && (
          <button
            type="button"
            aria-label="Clear date"
            onClick={() => set("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-muted hover:bg-ground hover:text-ink"
          >
            <X aria-hidden className="h-4 w-4" />
          </button>
        )}
      </div>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className="z-[60] rounded-2xl border border-line bg-white p-2 shadow-xl">
          <DayPicker
            // The site's green instead of the library's blue (its variables live on its own root).
            style={{ ["--rdp-accent-color" as string]: "var(--color-accent)", ["--rdp-accent-background-color" as string]: "var(--color-accent-soft)", ["--rdp-day-height" as string]: "40px", ["--rdp-day-width" as string]: "40px" }}
            mode="single"
            selected={picked}
            defaultMonth={picked}
            onSelect={(d) => {
              set(d ? toIso(d) : "");
              setOpen(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
