"use client";

import { formatCurrency } from "@/lib/utils";

export interface HandoverBreakdownData {
  byDay: { date: string; amount: number }[];
  cashIn: number;
  cashOut: number;
}

const dayLabel = (d: string) => {
  const t = new Date(`${d}T12:00:00+05:30`);
  return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
};

/**
 * Which day's cash a cashier handover was: the cash that came in on each day since the handover before it
 * (lib/cashRegister.ts `breakdown`), e.g. "10 Nov ₹5,000 · 12 Nov ₹7,000". When the days do not add up to the amount
 * handed over (cash spent or banked in between, or cash kept back), a line says so.
 */
export function HandoverBreakdown({ amount, breakdown, className = "" }: { amount: number; breakdown?: HandoverBreakdownData | null; className?: string }) {
  if (!breakdown) return null;
  const days = breakdown.byDay || [];
  const diff = Math.round((Number(amount) || 0) - (Number(breakdown.cashIn) || 0));
  return (
    <div className={`text-[10px] leading-snug text-slate-600 ${className}`}>
      {days.length > 0 ? (
        <p>
          <span className="font-semibold text-slate-500">Cash by day: </span>
          {days.map((d, i) => (
            <span key={d.date} className="whitespace-nowrap">
              {i > 0 && " · "}
              {dayLabel(d.date)} <b className="font-mono">{formatCurrency(d.amount)}</b>
            </span>
          ))}
        </p>
      ) : (
        <p>No cash came in since the handover before this one.</p>
      )}
      {Math.abs(diff) >= 1 && (
        <p className="text-amber-700">
          Cash in {formatCurrency(breakdown.cashIn)}
          {breakdown.cashOut > 0 ? ` (cash out ${formatCurrency(breakdown.cashOut)})` : ""}, handed over {formatCurrency(amount)}, difference{" "}
          {diff > 0 ? "+" : "−"}
          {formatCurrency(Math.abs(diff))}
        </p>
      )}
    </div>
  );
}
