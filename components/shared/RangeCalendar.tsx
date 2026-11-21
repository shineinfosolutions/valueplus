"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { todayInIndia } from "@/lib/today";
import { monthGrid, rangeLabel, tapDay, type RangePick } from "@/lib/range-pick";

const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const addDays = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const monthName = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

/** Quick ranges on the side of the calendar. */
function presets(today: string): { label: string; from: string; to: string }[] {
  const first = `${today.slice(0, 8)}01`;
  const lastMonthEnd = addDays(first, -1);
  return [
    { label: "Today", from: today, to: today },
    { label: "Yesterday", from: addDays(today, -1), to: addDays(today, -1) },
    { label: "Last 7 Days", from: addDays(today, -6), to: today },
    { label: "This Month", from: first, to: today },
    { label: "Last Month", from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
  ];
}

/**
 * One calendar for a From - To range (owner, 2026-11-21, like Petpooja POS): first tap From, second tap To, the same
 * day twice = one day; quick ranges on the side; one month on a phone, two side by side on a computer. Future days are
 * greyed out. Days are India days.
 */
export function RangeCalendar({
  open,
  from,
  to,
  onApply,
  onClose,
  title = "Custom Date Range",
}: {
  open: boolean;
  from?: string;
  to?: string;
  onApply: (from: string, to: string) => void;
  onClose: () => void;
  title?: string;
}) {
  const today = todayInIndia();
  const [pick, setPick] = useState<RangePick>({ from: from || today, to: to || from || today, picking: false });
  // The month shown first (the second, on a computer, is the next month).
  const [view, setView] = useState(() => ({ y: Number((from || today).slice(0, 4)), m: Number((from || today).slice(5, 7)) }));
  const [hover, setHover] = useState("");

  useEffect(() => {
    if (!open) return;
    const f = from || today;
    setPick({ from: f, to: to || f, picking: false });
    setView({ y: Number(f.slice(0, 4)), m: Number(f.slice(5, 7)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const shift = (n: number) =>
    setView((v) => {
      const d = new Date(Date.UTC(v.y, v.m - 1 + n, 1));
      return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
    });
  const next = (() => {
    const d = new Date(Date.UTC(view.y, view.m, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
  })();

  // While the To day is awaited, the days up to the one under the finger / mouse are shown as the range.
  const endShown = pick.picking && hover ? hover : pick.to;
  const lo = pick.picking && hover && hover < pick.from ? hover : pick.from;
  const hi = pick.picking && hover && hover < pick.from ? pick.from : endShown;

  const month = (y: number, m: number, extraClass = "") => (
    <div className={`w-full ${extraClass}`}>
      <p className="mb-1.5 text-center text-sm font-black text-slate-800">{monthName(y, m)}</p>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {WEEK.map((w) => (
          <span key={w} className="py-1 text-[10px] font-bold uppercase text-slate-400">{w}</span>
        ))}
        {monthGrid(y, m).map((day, i) => {
          if (!day) return <span key={`b${i}`} />;
          const future = day > today;
          const isEnd = day === lo || day === hi;
          const inside = day > lo && day < hi;
          return (
            <button
              key={day}
              type="button"
              disabled={future}
              onClick={() => setPick((p) => tapDay(p, day))}
              onMouseEnter={() => setHover(day)}
              className={`h-9 text-xs font-semibold transition-colors ${
                future
                  ? "cursor-not-allowed text-slate-300"
                  : isEnd
                  ? "rounded-lg bg-[#3F63AD] font-black text-white"
                  : inside
                  ? "bg-blue-100 text-[#30539C]"
                  : day === today
                  ? "rounded-lg font-black text-[#3F63AD] ring-1 ring-[#3F63AD]/40 hover:bg-slate-100"
                  : "rounded-lg text-slate-700 hover:bg-slate-100"
              }`}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[calc(100vw-1.5rem)] p-4 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-800">
            <CalendarIcon className="h-4 w-4 text-[#3F63AD]" /> {title}
          </DialogTitle>
        </DialogHeader>

        {/* From - To, as picked so far */}
        <div className="grid grid-cols-2 gap-2">
          <div className={`rounded-lg border px-3 py-1.5 ${!pick.picking ? "border-[#3F63AD] bg-blue-50/60" : "border-slate-200"}`}>
            <p className="text-[10px] font-bold uppercase text-slate-500">From</p>
            <p className="text-sm font-black text-slate-800">{rangeLabel(pick.from, pick.from)}</p>
          </div>
          <div className={`rounded-lg border px-3 py-1.5 ${pick.picking ? "border-[#3F63AD] bg-blue-50/60" : "border-slate-200"}`}>
            <p className="text-[10px] font-bold uppercase text-slate-500">To</p>
            <p className="text-sm font-black text-slate-800">{pick.picking ? "Tap the last day" : rangeLabel(pick.to, pick.to)}</p>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          {/* Quick ranges */}
          <div className="flex gap-1.5 overflow-x-auto sm:w-32 sm:flex-col sm:overflow-visible">
            {presets(today).map((p) => {
              const on = !pick.picking && pick.from === p.from && pick.to === p.to;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setPick({ from: p.from, to: p.to, picking: false });
                    setView({ y: Number(p.from.slice(0, 4)), m: Number(p.from.slice(5, 7)) });
                  }}
                  className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-left text-xs font-bold ${on ? "border-[#3F63AD] bg-[#3F63AD] text-white" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* The calendar */}
          <div className="relative flex-1" onMouseLeave={() => setHover("")}>
            <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="absolute left-0 top-0 rounded-md p-1 text-slate-600 hover:bg-slate-100">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button type="button" aria-label="Next month" onClick={() => shift(1)} className="absolute right-0 top-0 rounded-md p-1 text-slate-600 hover:bg-slate-100">
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="flex gap-6">
              {month(view.y, view.m)}
              {month(next.y, next.m, "hidden sm:block")}
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500">Tap the first day, then the last day. Tap the same day twice for one day.</p>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={pick.picking}
            onClick={() => onApply(pick.from, pick.to)}
            className="bg-[#3F63AD] font-bold text-white hover:bg-[#2E4F95]"
          >
            Apply {rangeLabel(pick.from, pick.picking ? pick.from : pick.to)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
