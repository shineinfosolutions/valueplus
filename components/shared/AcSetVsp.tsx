"use client";

import type { AcSet } from "@/lib/ac-pair";

const inr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

/**
 * The VSP of a split AC shown as the set (owner, 2026-11-19): "AC set VSP (Indoor + Outdoor) ₹29,990 · Indoor ₹29,989
 * · Outdoor ₹1". An outdoor unit whose indoor unit is not in the product list shows its own ₹1 price instead.
 */
export function AcSetVsp({ set, className = "" }: { set: AcSet; className?: string }) {
  if (set.role === "outdoor" && !set.partnerName) {
    return (
      <div className={`text-[11px] leading-tight text-sky-700 ${className}`}>
        <p className="font-semibold">Outdoor unit: {inr(set.outdoorPrice)}</p>
        <p className="text-[10px] text-slate-500">(indoor unit not in the product list)</p>
      </div>
    );
  }
  return (
    <div className={`text-[11px] leading-tight ${className}`} title={set.partnerName ? `${set.role === "indoor" ? "Outdoor" : "Indoor"} unit: ${set.partnerName}` : undefined}>
      <p className="font-semibold text-emerald-700">AC set VSP (Indoor + Outdoor): {inr(set.setVsp)}</p>
      <p className="text-[10px] text-slate-600">
        <span className={set.role === "indoor" ? "font-semibold text-slate-800" : ""}>Indoor {inr(set.indoorPrice)}</span>
        {" · "}
        <span className={set.role === "outdoor" ? "font-semibold text-slate-800" : ""}>Outdoor {inr(set.outdoorPrice)}</span>
      </p>
    </div>
  );
}
