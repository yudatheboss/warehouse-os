"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";

/** A row of tabs as links (?tab=...). The pill slides to the one you pick. */
export function Tabs({ tabs, current, base, id }: { tabs: [string, string, number?][]; current: string; base: string; id: string }) {
  return (
    <div className="mb-5 flex gap-1 rounded-full bg-white p-1 shadow-sm ring-1 ring-line">
      {tabs.map(([key, label, count]) => (
        <Link
          key={key}
          href={`${base}?tab=${key}`}
          scroll={false}
          className={cn("relative flex-1 rounded-full px-3 py-2 text-center text-sm font-semibold", current === key ? "text-white" : "text-muted hover:text-ink")}
        >
          {current === key && (
            <motion.span layoutId={`tab-${id}`} className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", damping: 30, stiffness: 400 }} />
          )}
          <span className="relative">
            {label}
            {count !== undefined && <span className={cn("ml-1.5 text-xs", current === key ? "text-white/60" : "text-muted")}>{count}</span>}
          </span>
        </Link>
      ))}
    </div>
  );
}
