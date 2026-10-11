"use client";

import { useId } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";

export type ChartPoint = { v: number; date: string; day: string; avg: string };

/**
 * The Home sales line (Recharts): a smooth area that runs to the card's
 * edges. Moving across it (or dragging a finger) locks a dot onto the line at
 * the nearest day, with that day's sales, the date and the week's average.
 */
export function SalesChart({ points }: { points: ChartPoint[] }) {
  const fade = useId().replace(/:/g, "");
  return (
    <div className="-mx-5 -mb-5 mt-6 h-28 touch-pan-y sm:-mx-6 sm:-mb-6 sm:h-36" aria-label="Sales per day, last 30 days">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="white" stopOpacity={0.16} />
              <stop offset="100%" stopColor="white" stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={[0, "dataMax"]} />
          <Tooltip
            cursor={{ stroke: "rgba(255,255,255,0.3)", strokeWidth: 1 }}
            isAnimationActive={false}
            offset={14}
            wrapperStyle={{ outline: "none", zIndex: 10 }}
            content={({ active, payload }) => {
              const p = active && payload?.[0]?.payload ? (payload[0].payload as ChartPoint) : null;
              if (!p) return null;
              return (
                <div className="whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs text-ink shadow-lg">
                  <span className="block font-semibold tabular-nums">{p.day}</span>
                  <span className="block text-muted">
                    {p.date} · week avg {p.avg}
                  </span>
                </div>
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="v"
            stroke="rgba(255,255,255,0.7)"
            strokeWidth={1.5}
            fill={`url(#${fade})`}
            animationDuration={600}
            activeDot={{ r: 5, fill: "white", stroke: "#16181d", strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
