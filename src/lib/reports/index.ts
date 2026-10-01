import { pdfLines } from "./pdf-lines";
import type { ParsedReport } from "./types";
import * as sellerSkuReport from "./seller-sku-report";

/**
 * Every sales-report format the app can read. To add one (a CSV export, a new
 * layout), write a reader with recognises() and read() returning ParsedReport
 * and add it here. The first that recognises the file reads it.
 */
const PDF_READERS = [sellerSkuReport];

export class UnknownReport extends Error {}

export async function readSalesReport(bytes: Uint8Array, filename: string): Promise<ParsedReport> {
  const isPdf = filename.toLowerCase().endsWith(".pdf") || (bytes[0] === 0x25 && bytes[1] === 0x50); // %P
  if (!isPdf) throw new UnknownReport("Upload the PDF report from the sales software.");
  let lines;
  try {
    lines = (await pdfLines(bytes)).lines;
  } catch {
    throw new UnknownReport("That file could not be opened as a PDF.");
  }
  if (!lines.length) throw new UnknownReport("That PDF has no text in it. It may be a scan or a photo.");
  const reader = PDF_READERS.find((r) => r.recognises(lines));
  if (!reader) throw new UnknownReport("That PDF is not a sales report the app knows how to read.");
  return reader.read(lines);
}

export type { ParsedReport } from "./types";
