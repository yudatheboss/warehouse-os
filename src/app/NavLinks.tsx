"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";

/** The top tabs. The one you are on is filled in. */
export function NavLinks({ admin }: { admin: boolean }) {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  // On a phone the row scrolls sideways; keep the current tab in view.
  useEffect(() => {
    nav.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [path]);
  const tabs: [string, string][] = [
    ["/", "Home"],
    ["/warehouses", "Warehouses"],
    ["/products", "Products"],
    ["/sales", "Sales"],
    ["/balance", "Balance"],
    ...(admin ? ([["/people", "People"]] as [string, string][]) : []),
  ];
  const on = (href: string) => (href === "/" ? path === "/" : path.startsWith(href) || (href === "/warehouses" && path.startsWith("/deliveries")));
  return (
    <nav ref={nav} className="-mx-4 flex w-[calc(100%+2rem)] gap-1 overflow-x-auto px-4 text-sm font-semibold [scrollbar-width:none] sm:mx-0 sm:w-auto sm:overflow-visible sm:px-0">
      {tabs.map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={on(href) ? "page" : undefined}
          className={cn("press shrink-0 rounded-full px-3 py-1.5", on(href) ? "bg-ink text-white" : "text-muted hover:bg-ground hover:text-ink")}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
