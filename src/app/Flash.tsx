"use client";

import { Suspense, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

/**
 * A short notice after something is saved ("Saved.", "Delivery received."),
 * shown once as a pop-up instead of a strip on the page. The flag that
 * carried it (e.g. ?added=1) is then taken off the address, so a refresh or
 * a shared link does not show it again.
 */
function FlashInner({ message, param }: { message: string | null | false | undefined; param: string | string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const shown = useRef(false);
  useEffect(() => {
    if (!message || shown.current) return;
    shown.current = true;
    toast.success(message);
    const next = new URLSearchParams(search.toString());
    for (const p of Array.isArray(param) ? param : [param]) next.delete(p);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  }, [message, param, pathname, router, search]);
  return null;
}

/** Reading the address needs a Suspense boundary; this keeps it out of every page. */
export function Flash(props: { message: string | null | false | undefined; param: string | string[] }) {
  return (
    <Suspense>
      <FlashInner {...props} />
    </Suspense>
  );
}
