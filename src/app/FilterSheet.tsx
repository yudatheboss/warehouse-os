"use client";

import { type ReactNode } from "react";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

/**
 * A Filter button that opens a bottom sheet (Vaul: swipe down or tap outside
 * to close). The filters themselves are a plain GET form passed in as
 * children, so the page reads them from the URL.
 */
export function FilterSheet({ count, title, children }: { count: number; title: string; children: ReactNode }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" className="shrink-0 px-4">
          Filter
          {count > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] text-white">{count}</span>}
        </Button>
      </SheetTrigger>
      <SheetContent title={title}>
        <div className="overflow-y-auto p-5 pb-8 sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{title}</h2>
            <SheetClose asChild>
              <Button variant="ghost" size="sm">
                Close
              </Button>
            </SheetClose>
          </div>
          {children}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** A row of tappable choices that behaves like radio buttons inside a GET form. */
export function Choices({ name, value, options }: { name: string; value: string; options: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([v, label]) => (
        <label key={v} className="press cursor-pointer">
          <input type="radio" name={name} value={v} defaultChecked={value === v} className="peer sr-only" />
          <span className="flex min-h-10 items-center rounded-full border-2 border-line px-4 text-sm font-semibold peer-checked:border-ink peer-checked:bg-ink peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-accent">
            {label}
          </span>
        </label>
      ))}
    </div>
  );
}
