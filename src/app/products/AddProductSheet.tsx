"use client";

import { useState } from "react";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { addProduct } from "./actions";

/**
 * Add product: the button top right, and a panel that slides up with the
 * product fields, the same as Record payment on Balance.
 */
export function AddProductSheet({
  children,
  startOpen = false,
  returnTo,
}: {
  children: React.ReactNode;
  /** Open on arrival (from "+ New product" on a sales statement or a delivery). */
  startOpen?: boolean;
  /** Where to go once the product is added, instead of its own page. */
  returnTo?: string;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button className="shrink-0">
          <span aria-hidden className="text-lg leading-none">
            +
          </span>
          Add product
        </Button>
      </SheetTrigger>

      <SheetContent title="Add product" className="max-w-2xl">
                <div className="overflow-y-auto overflow-x-hidden p-5 pb-8 sm:p-6">
                  <div className="mb-1 flex items-center justify-between">
                    <h2 className="text-lg font-semibold">Add product</h2>
                    <SheetClose asChild>
                      <Button variant="ghost" size="sm">
                        Close
                      </Button>
                    </SheetClose>
                  </div>
                  <p className="mb-5 text-sm text-muted">Every product needs its own SKU. A product that already exists is refused.</p>
                  <form action={addProduct} className="flex min-w-0 flex-col gap-5 [&_input:not([type=checkbox])]:w-full [&_input]:min-w-0 [&_label]:min-w-0 [&_select]:w-full [&_select]:min-w-0">
                    {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
                    {children}
                    <Button size="lg">{returnTo ? "Add product and go back" : "Add product"}</Button>
                  </form>
                </div>
      </SheetContent>
    </Sheet>
  );
}
