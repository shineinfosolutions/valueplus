"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { placesOfAudit } from "@/lib/audit-locations";
import { isSoldLine } from "@/lib/audit-sold";

/**
 * A finished stock audit's full report from the WhatsApp link (no sign-in; the code expires after 30 days): every
 * product with system / found / difference, place by place, and "Save as PDF" (the phone's print to PDF).
 */
export default function AuditReportPage() {
  const params = useParams();
  const code = String(params?.code || "");
  const [a, setA] = useState<any | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!code) return;
    fetch(`/api/track/audit?c=${encodeURIComponent(code)}`)
      .then((r) => r.json())
      .then((j) => (j.success ? setA(j.data) : setError(j.error || "This report link is not valid.")))
      .catch(() => setError("Could not load the report. Check the connection."));
  }, [code]);

  const places = placesOfAudit(a);
  const items: any[] = [...(a?.items || [])].sort((x, y) => String(x.category || "").localeCompare(String(y.category || "")) || String(x.productName).localeCompare(String(y.productName)));
  const kind = a?.kind === "mobile" ? "Mobile" : a?.kind === "electronic" ? "Electronics" : "All products";
  const mismatch = items.filter((i) => (Number(i.difference) || 0) !== 0).length;

  return (
    <main className="min-h-screen bg-white px-3 py-4 text-slate-900 print:p-0">
      <style>{`@media print { .no-print { display: none !important } @page { size: A4; margin: 10mm } }`}</style>
      {error && <p className="mx-auto mt-6 max-w-xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700">{error}</p>}
      {!error && !a && <p className="mt-6 text-center text-sm text-slate-500">Loading...</p>}
      {a && (
        <div className="mx-auto max-w-4xl">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-[#30539C]">Value Plus · Stock Audit Report</p>
              <h1 className="text-lg font-black">{kind} audit · {a.auditDate}</h1>
              <p className="text-xs text-slate-600">
                Audit by {a.completedBy || a.auditor || "—"} · {items.length} products · system {a.totalExpected ?? "—"} · found {a.totalPhysical ?? "—"} · {mismatch} mismatch{mismatch === 1 ? "" : "es"}
              </p>
            </div>
            <button type="button" onClick={() => window.print()} className="no-print rounded-lg bg-[#3F63AD] px-4 py-2 text-sm font-bold text-white">
              Save as PDF
            </button>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border p-1.5 text-left">Product</th>
                  <th className="border p-1.5">System</th>
                  {places.map((p) => (
                    <th key={p.key} className="border p-1.5">{p.label}</th>
                  ))}
                  <th className="border p-1.5">Found</th>
                  <th className="border p-1.5">Diff</th>
                  <th className="border p-1.5 text-left">Note</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i, n) => {
                  const diff = Number(i.difference) || 0;
                  return (
                    <tr key={n} className={diff ? "bg-rose-50" : ""}>
                      <td className="border p-1.5">
                        <span className="font-semibold">{i.productName}</span>
                        {i.vpCode && <span className="block font-mono text-[9px] text-slate-500">VP {i.vpCode}</span>}
                      </td>
                      <td className="border p-1.5 text-center font-mono">{i.expectedStock}</td>
                      {places.map((p) => (
                        <td key={p.key} className="border p-1.5 text-center font-mono">{Number(i.locations?.[p.key]) || ""}</td>
                      ))}
                      <td className="border p-1.5 text-center font-mono font-bold">{isSoldLine(i) ? "Sold" : i.counted === false ? "—" : i.physicalStock}</td>
                      <td className={`border p-1.5 text-center font-mono font-bold ${diff ? "text-rose-700" : "text-emerald-700"}`}>{diff > 0 ? `+${diff}` : diff}</td>
                      <td className="border p-1.5">{i.remarks || ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </main>
  );
}
