"use client";

import React, { useMemo, useState } from "react";
import { Target, Award, Package } from "lucide-react";
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from "recharts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/utils";

/**
 * One Sales Target card (from GET /api/sales-targets): target / achieved / remaining, a graph of sale by day against
 * the target (a click on a day lists its bills), the bills, the other products sold and the incentive. Used on the
 * Sales Targets page and in the Staff Leaderboard's staff panel.
 */
export const dayLabel = (d: string) => {
  const t = new Date(`${d}T12:00:00+05:30`);
  return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
};

function Bar2({ pct, tone }: { pct: number | null; tone: string }) {
  const w = Math.max(0, Math.min(100, pct || 0));
  return (
    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${w}%` }} />
    </div>
  );
}

/** One target: the figures, a graph of sale by day against the target, the other products sold, the incentive. */
/** A bill number that opens the invoice in a new tab. */
export const BillLink = ({ no }: { no: string }) => (
  <a href={`/invoice?billid=${encodeURIComponent(no)}`} target="_blank" rel="noopener noreferrer" className="font-mono font-bold text-[#30539C] hover:underline" title="Open the invoice">
    {no}
  </a>
);

export function TargetCard({ t }: { t: any }) {
  const r = t.report;
  // The bills behind the figures: all of them ("bills on target"), or one day's (a click on the graph).
  const [billsOpen, setBillsOpen] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const shownBills = (r.bills || []).filter((b: any) => !day || b.date === day);
  const openDay = (d: string | null) => {
    setDay(d);
    setBillsOpen(true);
  };
  const name = [r.target.brand, r.target.product].filter(Boolean).join(" · ") || "All products";
  // Running total by day, for the line against the target.
  const chart = useMemo(() => {
    let run = 0;
    return (r.byDay || []).map((d: any) => {
      run += d.amount;
      return { date: d.date, day: dayLabel(d.date), sale: d.amount, total: Math.round(run), units: d.qty };
    });
  }, [r.byDay]);
  const done = (r.percent.amount ?? 100) >= 100 && (r.percent.qty ?? 100) >= 100;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-black text-slate-900 flex items-center gap-1.5">
            <Target className="w-4 h-4 text-purple-600" /> {t.taskTitle} <span className="font-semibold text-slate-500">· {t.assignedStaff}</span>
          </p>
          <p className="text-[11px] text-slate-500">
            {name} · counted {dayLabel(r.from)} to {dayLabel(r.to)} · due {t.dueDate}
          </p>
        </div>
        <Badge className={done ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}>{done ? "Target achieved" : "In progress"}</Badge>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {r.target.amount > 0 && (
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 space-y-1.5">
            <p className="text-[10px] font-bold uppercase text-slate-500">Amount</p>
            <div className="grid grid-cols-3 gap-1 text-center">
              <div><p className="text-[10px] text-slate-500">Target</p><p className="text-sm font-black font-mono">{formatCurrency(r.target.amount)}</p></div>
              <div><p className="text-[10px] text-slate-500">Achieved</p><p className="text-sm font-black font-mono text-emerald-700">{formatCurrency(r.achieved.amount)}</p></div>
              <div><p className="text-[10px] text-slate-500">Remaining</p><p className="text-sm font-black font-mono text-rose-700">{formatCurrency(r.remaining.amount)}</p></div>
            </div>
            <Bar2 pct={r.percent.amount} tone="bg-emerald-500" />
            <p className="text-[10px] text-slate-500 text-right">{r.percent.amount ?? 0}% done</p>
          </div>
        )}
        {r.target.qty > 0 && (
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 space-y-1.5">
            <p className="text-[10px] font-bold uppercase text-slate-500">Units</p>
            <div className="grid grid-cols-3 gap-1 text-center">
              <div><p className="text-[10px] text-slate-500">Target</p><p className="text-sm font-black font-mono">{r.target.qty}</p></div>
              <div><p className="text-[10px] text-slate-500">Sold</p><p className="text-sm font-black font-mono text-emerald-700">{r.achieved.qty}</p></div>
              <div><p className="text-[10px] text-slate-500">Remaining</p><p className="text-sm font-black font-mono text-rose-700">{r.remaining.qty}</p></div>
            </div>
            <Bar2 pct={r.percent.qty} tone="bg-blue-500" />
            <p className="text-[10px] text-slate-500 text-right">{r.percent.qty ?? 0}% done</p>
          </div>
        )}
        {!(r.target.amount > 0) && !(r.target.qty > 0) && (
          <p className="text-xs text-slate-500">Sold so far: {formatCurrency(r.achieved.amount)} · {r.achieved.qty} units.</p>
        )}
      </div>

      <div className="flex flex-wrap gap-2 text-[11px]">
        <button
          type="button"
          onClick={() => openDay(null)}
          className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-[#30539C] underline decoration-dotted hover:bg-slate-200"
          title="See every bill"
        >
          {r.achieved.bills} bills on target
        </button>
        <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 font-bold text-amber-800 flex items-center gap-1">
          <Award className="w-3 h-3" /> Incentive in this period: {formatCurrency(r.incentive)}
        </span>
      </div>

      {/* Sale by day, and the running total against the target */}
      {chart.length > 0 && <p className="text-[10px] text-slate-400">Click a day&apos;s bar to see that day&apos;s bills.</p>}
      <div className="h-56 w-full">
        {chart.length === 0 ? (
          <p className="h-full flex items-center justify-center text-xs text-slate-400 border rounded-xl">No sale on this target yet.</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="day" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => (v >= 100000 ? `${(v / 100000).toFixed(1)}L` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} width={44} />
              <Tooltip formatter={(v: any, k: any) => [formatCurrency(Number(v)), k === "sale" ? "Sale that day" : "Total so far"]} />
              <Bar
                dataKey="sale"
                fill="#93c5fd"
                radius={[4, 4, 0, 0]}
                cursor="pointer"
                onClick={(d: any) => {
                  const date = d?.payload?.date ?? d?.date;
                  if (date) openDay(date);
                }}
              />
              <Line type="monotone" dataKey="total" stroke="#16a34a" strokeWidth={2} dot={false} />
              {r.target.amount > 0 && <ReferenceLine y={r.target.amount} stroke="#e11d48" strokeDasharray="5 4" label={{ value: "Target", fontSize: 10, fill: "#e11d48", position: "insideTopRight" }} />}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Products sold that are not part of this target */}
      {(r.target.brand || r.target.product) && (
        <details className="rounded-xl border border-slate-200">
          <summary className="cursor-pointer select-none px-3 py-2 text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5" /> Other products sold: {r.otherTotal.qty} units · {formatCurrency(r.otherTotal.amount)}
          </summary>
          {r.other.length === 0 ? (
            <p className="px-3 pb-3 text-xs text-slate-500">None.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto border-t">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th className="p-2 text-left">Product</th><th className="p-2 text-left">Bill</th><th className="p-2 text-right">Units</th><th className="p-2 text-right">Amount</th></tr></thead>
                <tbody className="divide-y">
                  {r.other.map((o: any) => (
                    <tr key={o.name}>
                      <td className="p-2">{o.name}</td>
                      <td className="p-2">
                        <span className="flex flex-wrap gap-x-2">{(o.bills || []).map((no: string) => <BillLink key={no} no={no} />)}</span>
                      </td>
                      <td className="p-2 text-right font-mono">{o.qty}</td>
                      <td className="p-2 text-right font-mono">{formatCurrency(o.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </details>
      )}

      <Dialog open={billsOpen} onOpenChange={setBillsOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {day ? `${dayLabel(day)}: ` : ""}
              {shownBills.length} bill{shownBills.length === 1 ? "" : "s"} · {formatCurrency(shownBills.reduce((a: number, b: any) => a + b.amount, 0))}
            </DialogTitle>
            <DialogDescription>
              {t.taskTitle} · {t.assignedStaff} · {name}. Only the target&apos;s products on each bill are counted. Click a bill number to open the invoice.
            </DialogDescription>
          </DialogHeader>
          {day && (
            <Button size="sm" variant="outline" className="h-7 w-fit text-xs" onClick={() => setDay(null)}>
              Show all days
            </Button>
          )}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="p-2 text-left">Bill</th>
                  <th className="p-2 text-left">Date</th>
                  <th className="p-2 text-left">Customer</th>
                  <th className="p-2 text-right">Units</th>
                  <th className="p-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {shownBills.length === 0 ? (
                  <tr><td colSpan={5} className="p-4 text-center text-slate-500">No bill.</td></tr>
                ) : (
                  shownBills.map((b: any) => (
                    <tr key={`${b.invoiceNumber}-${b.date}`}>
                      <td className="p-2"><BillLink no={b.invoiceNumber} /></td>
                      <td className="p-2 whitespace-nowrap">{dayLabel(b.date)}</td>
                      <td className="p-2">{b.customerName || "—"}</td>
                      <td className="p-2 text-right font-mono">{b.qty}</td>
                      <td className="p-2 text-right font-mono">{formatCurrency(b.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {shownBills.length > 0 && (
                <tfoot className="bg-slate-50 font-bold">
                  <tr>
                    <td className="p-2" colSpan={3}>Total</td>
                    <td className="p-2 text-right font-mono">{shownBills.reduce((a: number, b: any) => a + b.qty, 0)}</td>
                    <td className="p-2 text-right font-mono">{formatCurrency(shownBills.reduce((a: number, b: any) => a + b.amount, 0))}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
