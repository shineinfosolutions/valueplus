/**
 * The audit report sent to WhatsApp when an audit is finished (owner, 2026-11-21): date, who audited, Mobile or
 * Electronic, pieces counted today and yesterday, pieces sold since, the mismatches and a link to the full report
 * (opens without signing in, can be saved as PDF). No imports: used by the server, the screen and the tests.
 */

export interface AuditReportSummary {
  date: string; // YYYY-MM-DD (India)
  by: string;
  kind: string; // "mobile" | "electronic" | "all"
  piecesToday: number;
  systemToday: number;
  /** Pieces counted in the previous audit of the same kind, and its date; null when there was none. */
  piecesYesterday: number | null;
  yesterdayDate: string | null;
  soldSince: number;
  mismatches: { name: string; system: number; found: number }[];
  url: string;
}

const dayText = (ymd: string) => {
  const [y, m, d] = String(ymd || "").split("-").map(Number);
  if (!y || !m || !d) return ymd;
  return `${d} ${new Date(Date.UTC(y, m - 1, d)).toLocaleString("en-IN", { month: "short", timeZone: "UTC" })} ${y}`;
};
const kindText = (k: string) => (k === "mobile" ? "Mobile" : k === "electronic" ? "Electronics" : "All products");

export function auditReportMessage(s: AuditReportSummary, maxMismatches = 15): string {
  const lines = [
    `📋 *Stock Audit Report*`,
    `Date: ${dayText(s.date)}`,
    `Audit by: ${s.by || "—"}`,
    `Type: ${kindText(s.kind)}`,
    ``,
    `Products today: ${s.piecesToday} pieces (system ${s.systemToday})`,
    s.piecesYesterday === null ? `Yesterday: no audit` : `Yesterday${s.yesterdayDate ? ` (${dayText(s.yesterdayDate)})` : ""}: ${s.piecesYesterday} pieces`,
    `Sold since: ${s.soldSince} pieces`,
    ``,
  ];
  if (s.mismatches.length === 0) {
    lines.push(`✅ No mismatch`);
  } else {
    lines.push(`⚠️ Mismatch (${s.mismatches.length}):`);
    for (const m of s.mismatches.slice(0, maxMismatches)) {
      const diff = m.found - m.system;
      lines.push(`• ${m.name}: system ${m.system}, found ${m.found} (${diff > 0 ? "+" : ""}${diff})`);
    }
    if (s.mismatches.length > maxMismatches) lines.push(`…and ${s.mismatches.length - maxMismatches} more (see the report)`);
  }
  lines.push(``, `📄 Report (PDF): ${s.url}`);
  return lines.join("\n");
}
