"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A PDF drawn as pictures, page by page, so it shows on any phone. Browsers
 * that will not put a PDF inside a page (Android Chrome) still see it.
 */
export function PdfPages({ src, name }: { src: string; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { getDocumentProxy } = await import("unpdf");
        const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
        const pdf = await getDocumentProxy(bytes);
        const el = box.current;
        if (!el || cancelled) return;
        el.replaceChildren();
        const width = el.clientWidth || 360;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let i = 1; i <= pdf.numPages && !cancelled; i++) {
          const page = await pdf.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const view = page.getViewport({ scale: (width / base.width) * dpr });
          const canvas = document.createElement("canvas");
          canvas.width = view.width;
          canvas.height = view.height;
          canvas.style.width = "100%";
          canvas.style.display = "block";
          canvas.setAttribute("aria-label", `${name}, page ${i}`);
          el.append(canvas);
          await page.render({ canvasContext: canvas.getContext("2d")!, viewport: view, canvas }).promise;
        }
        if (!cancelled) setState("ok");
      } catch {
        if (!cancelled) setState("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [src, name]);

  return (
    <>
      <div ref={box} className="bg-white" />
      {state === "loading" && <p className="px-4 py-10 text-center text-sm text-muted">Opening the PDF…</p>}
      {state === "failed" && <p className="px-4 py-6 text-sm text-muted">This PDF cannot be shown here. Open it below.</p>}
    </>
  );
}
