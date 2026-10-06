"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Shows `text` (already formatted, "$13,379.63" or "1,008") and counts the
 * number in it up from zero when it first appears. The final text is exactly
 * the text given; only the moment before it is animated.
 */
export function CountUp({ text, ms = 700 }: { text: string; ms?: number }) {
  const [shown, setShown] = useState(text);
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const m = text.match(/-?[\d,]+(\.\d+)?/);
    if (!m || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const target = Number(m[0].replace(/,/g, ""));
    const decimals = m[1] ? m[1].length - 1 : 0;
    const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(t < 1 ? text.replace(m[0], fmt(target * eased)) : text);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, ms]);
  return <span className="tabular-nums">{shown}</span>;
}
