"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";

/**
 * The salesman's own Sales Targets on his dashboard: target, achieved and remaining (₹ and units) with a bar, from
 * the same numbers as the Sales Targets page (/api/sales-targets, counted fresh from the bills).
 */
export function SalesTargetsMini() {
  const { data } = useQuery({
    queryKey: ["sales-targets", "mine"],
    queryFn: async () => {
      const json = await (await fetch("/api/sales-targets")).json();
      return json.success ? (json.data as any[]) : [];
    },
    meta: { live: ["/api/invoices", "/api/staff/tasks"] },
  });
  const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const active = (data || []).filter((t) => !t.dueDate || t.dueDate >= today).slice(0, 3);
  if (active.length === 0) return null;

  return (
    <div className="rounded-xl border border-purple-200 border-l-4 border-l-purple-500 bg-white p-3 shadow-xs space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-black uppercase tracking-wide text-purple-950 flex items-center gap-1.5">
          <Target className="h-4 w-4 text-purple-600" /> My sales targets
        </p>
        <Link href="/staff/sales-targets">
          <Button size="sm" className="h-7 bg-purple-600 text-xs font-bold text-white hover:bg-purple-700">Details & graph</Button>
        </Link>
      </div>
      {active.map((t) => {
        const r = t.report;
        const pct = r.percent.amount ?? r.percent.qty ?? 0;
        return (
          <div key={t._id} className="rounded-lg bg-purple-50/50 p-2 text-xs">
            <p className="font-bold text-purple-950">
              {t.taskTitle} <span className="font-normal text-purple-800">· {[r.target.brand, r.target.product].filter(Boolean).join(" ") || "All products"} · due {t.dueDate}</span>
            </p>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-700">
              {r.target.amount > 0 && (
                <span>
                  ₹ <b>{formatCurrency(r.achieved.amount)}</b> of {formatCurrency(r.target.amount)} · left <b className="text-rose-700">{formatCurrency(r.remaining.amount)}</b>
                </span>
              )}
              {r.target.qty > 0 && (
                <span>
                  Units <b>{r.achieved.qty}</b> of {r.target.qty} · left <b className="text-rose-700">{r.remaining.qty}</b>
                </span>
              )}
              <span>Incentive <b className="text-amber-700">{formatCurrency(r.incentive)}</b></span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white">
              <div className="h-full rounded-full bg-purple-500" style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
