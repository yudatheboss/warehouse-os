"use client";

import { Drawer } from "vaul";
import { cn } from "@/lib/cn";

/**
 * A bottom sheet you can swipe down to close (Vaul). On a wide screen it sits
 * centred, no wider than a phone column. Every sheet on the site is this one.
 */
export const Sheet = Drawer.Root;
export const SheetTrigger = Drawer.Trigger;
export const SheetClose = Drawer.Close;

export function SheetContent({
  className,
  children,
  title,
  description,
  onPointerDownOutside,
  onInteractOutside,
  ...props
}: React.ComponentProps<typeof Drawer.Content> & { title: string; description?: string }) {
  // A calendar or menu opened from inside the sheet draws on top of the page, outside the
  // sheet; touching it must not count as touching outside and close the sheet.
  const inPopover = (e: { target: EventTarget | null; preventDefault(): void }) => {
    if (e.target instanceof Element && e.target.closest("[data-radix-popper-content-wrapper]")) e.preventDefault();
  };
  return (
    <Drawer.Portal>
      <Drawer.Overlay className="fixed inset-0 z-50 bg-ink/40" />
      <Drawer.Content
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white outline-none",
          className,
        )}
        onPointerDownOutside={(e) => {
          inPopover(e);
          onPointerDownOutside?.(e);
        }}
        onInteractOutside={(e) => {
          inPopover(e);
          onInteractOutside?.(e);
        }}
        {...props}
      >
        <div aria-hidden className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-line" />
        <Drawer.Title className="sr-only">{title}</Drawer.Title>
        <Drawer.Description className="sr-only">{description ?? title}</Drawer.Description>
        {children}
      </Drawer.Content>
    </Drawer.Portal>
  );
}
