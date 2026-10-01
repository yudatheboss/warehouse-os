import { getDocumentProxy } from "unpdf";

/**
 * A text-based PDF turned into lines of text, top to bottom, page by page.
 *
 * Pieces of text whose baselines are within 2.5pt are one line. That merges a
 * row the PDF draws in two slightly offset halves (the seller's summary puts
 * "AVG SALE / REVENUE" 1pt above the rest of its row) back into one. Pieces in
 * a line are ordered left to right and joined with a space.
 */
export type PdfLine = { page: number; y: number; text: string };

const SAME_LINE = 2.5;

export async function pdfLines(bytes: Uint8Array): Promise<{ pages: number; lines: PdfLine[] }> {
  const pdf = await getDocumentProxy(bytes);
  const lines: PdfLine[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    const pieces: { x: number; y: number; s: string }[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      pieces.push({ x: item.transform[4], y: item.transform[5], s: item.str.trim() });
    }
    pieces.sort((a, b) => b.y - a.y || a.x - b.x);
    let group: typeof pieces = [];
    const flush = () => {
      if (!group.length) return;
      group.sort((a, b) => a.x - b.x);
      lines.push({ page: p, y: Math.round(group[0].y), text: group.map((g) => g.s).join(" ").replace(/\s+/g, " ") });
      group = [];
    };
    for (const piece of pieces) {
      if (group.length && Math.abs(group[0].y - piece.y) > SAME_LINE) flush();
      group.push(piece);
    }
    flush();
  }
  return { pages: pdf.numPages, lines };
}
