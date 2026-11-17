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
  // Whole rupees only; a day left with paise of rounding (₹0.01) is not a day of cash.
  const days = (breakdown.byDay || []).map((d) => ({ ...d, amount: Math.round(Number(d.amount) || 0) })).filter((d) => d.amount >= 1);
  const diff = Math.round((Number(amount) || 0) - (Number(breakdown.cashIn) || 0));
  return (
    <div className={`min-w-0 max-w-full text-[10px] leading-snug text-slate-600 ${className}`}>
      {days.length > 0 ? (
        <div>
          <p className="font-semibold text-slate-500">Cash by day:</p>
          {/* One chip per day; the chips wrap onto the next line instead of running off the card. */}
          <div className="flex flex-wrap gap-x-2 gap-y-0.5">
            {days.map((d) => (
              <span key={d.date} className="whitespace-nowrap">
                {dayLabel(d.date)} <b className="font-mono">{formatCurrency(d.amount)}</b>
              </span>
            ))}
          </div>
        </div>
      ) : (
        <p>No cash came in since the handover before this one.</p>
      )}
      {Math.abs(diff) >= 1 && (
        <p className="text-amber-700">
          Cash in {formatCurrency(Math.round(breakdown.cashIn))}
          {breakdown.cashOut > 0 ? ` (cash out ${formatCurrency(Math.round(breakdown.cashOut))})` : ""}, handed over {formatCurrency(amount)}, difference{" "}
          {diff > 0 ? "+" : "−"}
          {formatCurrency(Math.abs(diff))}
        </p>
      )}
    </div>
  );
}
