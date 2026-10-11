"use client";

import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type SalesDay = { date: string; total: string; tiktok: number; whatnot: number; other: number };

const SERIES = [
  { key: "tiktok", label: "TikTok", color: "#ec4899" },
  { key: "whatnot", label: "Whatnot", color: "#0ea5e9" },
  { key: "other", label: "Not stated", color: "#b9babd" },
] as const;

const dollars = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/**
 * Sales by day (Recharts), each bar stacked by channel in that channel's own
 * colour. Hovering or tapping a bar shows the day, its total and each channel.
 */
export function SalesBars({ days }: { days: SalesDay[] }) {
  return (
    <div className="mt-6 h-32" aria-label="Sales by day">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={days} barCategoryGap={3} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
          <XAxis dataKey="date" hide />
          <YAxis hide />
          <Tooltip
            cursor={{ fill: "var(--color-ground)" }}
            isAnimationActive={false}
            wrapperStyle={{ outline: "none", zIndex: 10 }}
            content={({ active, payload }) => {
              const d = active && payload?.[0]?.payload ? (payload[0].payload as SalesDay) : null;
              if (!d) return null;
              const parts = SERIES.filter((s) => d[s.key] > 0);
              return (
                <div className="whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-lg">
                  <span className="block font-semibold tabular-nums">{d.total}</span>
                  <span className="block text-white/70">{d.date}</span>
                  {parts.length > 1 &&
                    parts.map((s) => (
                      <span key={s.key} className="mt-0.5 block tabular-nums text-white/80">
                        <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                        {s.label} {dollars(d[s.key])}
                      </span>
                    ))}
                </div>
              );
            }}
          />
          {SERIES.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} stackId="day" fill={s.color} radius={i === SERIES.length - 1 ? [2, 2, 0, 0] : 0} animationDuration={500} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
