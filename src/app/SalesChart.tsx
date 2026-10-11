"use client";

import { useId, useState } from "react";

export type ChartPoint = { x: number; y: number; date: string; day: string; avg: string; note?: string };

/**
 * The Home sales line, with a stock-chart crosshair: move across it (or drag a
 * finger) and a dot locks onto the line at the nearest day, with that day's
 * date, its sales and the week's average in a label. Points arrive already
 * placed and formatted by the server, in a 100 × 30 box.
 */
export function SalesChart({ line, points }: { line: string; points: ChartPoint[] }) {
  const [at, setAt] = useState<number | null>(null);
  const fade = useId();
  const p = at === null ? null : points[at];
  // The line runs to the card's edges; the dot stays a little inside them so it is never cut in half.
  const edge = p ? `clamp(10px, ${p.x}%, calc(100% - 10px))` : "";

  function track(e: React.PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 100;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].x - x) < Math.abs(points[best].x - x)) best = i;
    setAt(best);
  }

  return (
    <div
      // Runs to the card's edges, so the fill meets its rounded corners instead of stopping short of them.
      className="relative -mx-5 -mb-5 mt-6 h-28 touch-pan-y sm:-mx-6 sm:-mb-6 sm:h-36"
      onPointerMove={track}
      onPointerDown={track}
      onPointerLeave={() => setAt(null)}
    >
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="block h-full w-full" aria-label="Sales per day, last 30 days">
        <defs>
          <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="white" stopOpacity="0.16" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${line} L100,30 L0,30 Z`} fill={`url(#${fade})`} />
        <path d={line} className="fill-none stroke-white/70" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      {p && (
        <>
          {/* The guide down to the axis, and the dot on the line. */}
          <span className="pointer-events-none absolute bottom-0 w-px bg-white/30" style={{ left: edge, top: `${(p.y / 30) * 100}%` }} />
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-white shadow-[0_0_0_4px_rgba(255,255,255,0.15)]"
            style={{ left: edge, top: `${(p.y / 30) * 100}%` }}
          />
          <span
            className={`pointer-events-none absolute z-10 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs text-ink shadow-lg ${
              p.x < 20 ? "" : p.x > 80 ? "-translate-x-full" : "-translate-x-1/2"
            }`}
            style={{ left: `clamp(12px, ${p.x}%, calc(100% - 12px))`, bottom: `calc(${100 - (p.y / 30) * 100}% + 12px)` }}
          >
            <span className="block font-semibold tabular-nums">{p.day}</span>
            <span className="block text-muted">
              {p.date} · week avg {p.avg}
            </span>
            {p.note && <span className="block text-muted">{p.note[0].toUpperCase() + p.note.slice(1)}</span>}
          </span>
        </>
      )}
    </div>
  );
}
