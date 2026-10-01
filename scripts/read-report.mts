/* Read a sales report PDF the way the app does and print the result and its
   checks. Usage: npx tsx scripts/read-report.ts path/to/report.pdf [--json] */
import { readFileSync } from "fs";
import { readSalesReport } from "../src/lib/reports";

for (const f of process.argv.slice(2).filter((a) => !a.startsWith("--"))) {
  const r = await readSalesReport(new Uint8Array(readFileSync(f)), f);
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(r, null, 2));
    continue;
  }
  console.log(`\n${f.split("/").pop()}  [${r.format} v${r.formatVersion}]`);
  console.log(r.header);
  for (const c of r.checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.label}: ${c.detail}`);
  console.log("summary:", r.summary.map((s) => `${s.listingName} x${s.qty}`).join(" | "));
  const cut = r.lines.filter((l) => l.listingName !== l.listingNameFull);
  console.log(`lines ${r.lines.length}; names completed from summary: ${cut.length}; channels:`,
    r.lines.reduce((t, l) => ({ ...t, [l.channel ?? "?"]: (t[l.channel ?? "?"] ?? 0) + 1 }), {} as Record<string, number>));
  console.log("first/last line:", r.lines[0], r.lines.at(-1));
}
