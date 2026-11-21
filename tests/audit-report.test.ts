// WhatsApp audit report (lib/audit-report.ts).
import assert from "node:assert/strict";
import { auditReportMessage } from "@/lib/audit-report";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

const base = { date: "2026-11-21", by: "Ansh Gaur", kind: "mobile", piecesToday: 48, systemToday: 50, piecesYesterday: 52, yesterdayDate: "2026-11-20", soldSince: 4, mismatches: [], url: "https://x.test/a/abc" };

test("the format: date, by, type, today, yesterday, sold, link", () => {
  const m = auditReportMessage(base);
  for (const s of ["Date: 21 Nov 2026", "Audit by: Ansh Gaur", "Type: Mobile", "Products today: 48 pieces (system 50)", "Yesterday (20 Nov 2026): 52 pieces", "Sold since: 4 pieces", "✅ No mismatch", "📄 Report (PDF): https://x.test/a/abc"]) assert.ok(m.includes(s), s);
});

test("mismatches listed with the difference; no audit yesterday", () => {
  const m = auditReportMessage({ ...base, kind: "electronic", piecesYesterday: null, yesterdayDate: null, mismatches: [{ name: "VIVO Y29", system: 3, found: 2 }, { name: "LG TV", system: 1, found: 2 }] });
  for (const s of ["Type: Electronics", "Yesterday: no audit", "⚠️ Mismatch (2):", "• VIVO Y29: system 3, found 2 (-1)", "• LG TV: system 1, found 2 (+1)"]) assert.ok(m.includes(s), s);
});

console.log(`\n${passed} tests passed`);
