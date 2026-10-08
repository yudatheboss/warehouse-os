"use client";

import { useState } from "react";

export type ChartPoint = { x: number; y: number; date: string; day: string; avg: string };

/**
 * The Home sales line, with a stock-chart crosshair: move across it (or drag a
 * finger) and a dot locks onto the line at the nearest day, with that day's
 * date, its sales and the week's average in a label. Points arrive already
 * placed and formatted by the server, in a 100 × 30 box.
 */
export function SalesChart({ line, points }: { line: string; points: ChartPoint[] }) {
  const [at, setAt] = useState<number | null>(null);
  const p = at === null ? null : points[at];

  function track(e: React.PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 100;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].x - x) < Math.abs(points[best].x - x)) best = i;
    setAt(best);
  }

  return (
    <div
      className="relative mt-6 h-28 cursor-none touch-pan-y sm:h-36"
      onPointerMove={track}
      onPointerDown={track}
      onPointerLeave={() => setAt(null)}
    >
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="block h-full w-full" aria-label="Sales per day, last 30 days">
        <path d={`${line} L100,30 L0,30 Z`} className="fill-white/10" />
        <path d={line} className="fill-none stroke-white/70" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      {p && (
        <>
          {/* The guide down to the axis, and the dot on the line. */}
          <span className="pointer-events-none absolute bottom-0 w-px bg-white/30" style={{ left: `${p.x}%`, top: `${(p.y / 30) * 100}%` }} />
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-white shadow-[0_0_0_4px_rgba(255,255,255,0.15)]"
            style={{ left: `${p.x}%`, top: `${(p.y / 30) * 100}%` }}
          />
          <span
            className={`pointer-events-none absolute z-10 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs text-ink shadow-lg ${
              p.x < 20 ? "" : p.x > 80 ? "-translate-x-full" : "-translate-x-1/2"
            }`}
            style={{ left: `${p.x}%`, bottom: `calc(${100 - (p.y / 30) * 100}% + 12px)` }}
          >
            <span className="block font-semibold tabular-nums">{p.day}</span>
            <span className="block text-muted">
              {p.date} · week avg {p.avg}
            </span>
          </span>
        </>
      )}
    </div>
  );
}
