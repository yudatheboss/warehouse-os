"use client";

import { Bar, BarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type StockDay = { date: string; inn: number; out: number; units: number };

/**
 * Units in and out of stock per day (Recharts): green up for delivered, red
 * down for sold, one scale for both, from a middle line. Hovering or tapping
 * a day shows both and what was on hand at the end of it.
 */
export function StockChart({ days }: { days: StockDay[] }) {
  const data = days.map((d) => ({ ...d, down: -d.out }));
  const top = Math.max(1, ...days.flatMap((d) => [d.inn, d.out]));
  return (
    <div className="mt-4 h-20" aria-label="Units delivered and sold per day, last 30 days">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} stackOffset="sign" barCategoryGap={2} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
          <XAxis dataKey="date" hide />
          <YAxis hide domain={[-top, top]} />
          <ReferenceLine y={0} stroke="var(--color-line)" />
          <Tooltip
            cursor={{ fill: "var(--color-ground)" }}
            isAnimationActive={false}
            wrapperStyle={{ outline: "none", zIndex: 10 }}
            content={({ active, payload }) => {
              const d = active && payload?.[0]?.payload ? (payload[0].payload as StockDay) : null;
              if (!d) return null;
              return (
                <div className="whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-lg">
                  <span className="block font-semibold">{d.date}</span>
                  {d.inn > 0 && <span className="block tabular-nums text-emerald-300">+{d.inn.toLocaleString()} delivered</span>}
                  {d.out > 0 && <span className="block tabular-nums text-red-300">−{d.out.toLocaleString()} sold</span>}
                  <span className="block tabular-nums text-white/70">{d.units.toLocaleString()} on hand</span>
                </div>
              );
            }}
          />
          <Bar dataKey="inn" stackId="flow" fill="#10b981" radius={[2, 2, 0, 0]} animationDuration={500} />
          <Bar dataKey="down" stackId="flow" fill="#f87171" radius={[0, 0, 2, 2]} animationDuration={500} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
