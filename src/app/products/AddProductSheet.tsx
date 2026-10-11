"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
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
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="press flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-ink px-5 text-sm font-semibold text-white hover:bg-ink/85"
      >
        <span aria-hidden className="text-lg leading-none">
          +
        </span>
        Add product
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
              >
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Add product"
                  className="max-h-[92vh] w-full overflow-y-auto overflow-x-hidden rounded-t-3xl bg-white p-5 pb-8 shadow-2xl sm:max-w-2xl sm:rounded-3xl sm:p-6"
                  initial={{ y: "100%" }}
                  animate={{ y: 0 }}
                  exit={{ y: "100%" }}
                  transition={{ type: "spring", damping: 30, stiffness: 320 }}
                >
                  <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line sm:hidden" />
                  <div className="mb-1 flex items-center justify-between">
                    <h2 className="text-lg font-semibold">Add product</h2>
                    <button type="button" onClick={() => setOpen(false)} className="rounded-full px-3 py-1 text-sm text-muted hover:bg-ground">
                      Close
                    </button>
                  </div>
                  <p className="mb-5 text-sm text-muted">Every product needs its own SKU. A product that already exists is refused.</p>
                  <form action={addProduct} className="flex min-w-0 flex-col gap-5 [&_input:not([type=checkbox])]:w-full [&_input]:min-w-0 [&_label]:min-w-0 [&_select]:w-full [&_select]:min-w-0">
                    {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
                    {children}
                    <button className="min-h-12 rounded-full bg-ink text-base font-semibold text-white hover:bg-ink/85">
                      {returnTo ? "Add product and go back" : "Add product"}
                    </button>
                  </form>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
