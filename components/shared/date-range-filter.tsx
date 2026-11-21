"use client";

import React, { useState } from "react";
import { Calendar as CalendarIcon } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RangeCalendar } from "@/components/shared/RangeCalendar";
import { rangeLabel } from "@/lib/range-pick";
import { todayInIndia } from "@/lib/today";

export const DATE_FILTER_OPTIONS = [
  { label: "Today", value: "Today" },
  { label: "Yesterday", value: "Yesterday" },
  { label: "Last 7 Days", value: "Last 7 Days" },
  { label: "This Month", value: "This Month" },
  { label: "Last Month", value: "Last Month" },
  { label: "Last 3 Months", value: "Last 3 Months" },
  { label: "Last Year", value: "Last Year" },
  { label: "Custom Date Range", value: "Custom Date" },
] as const;

export type DateFilterType = (typeof DATE_FILTER_OPTIONS)[number]["value"];

// ── India-time calendar maths ─────────────────────────────────────────────────────────────────────────
// Every day here is a plain "YYYY-MM-DD" in India time. Moving a day or a month is done on that date itself
// (in UTC, which only does calendar arithmetic and has no clock in it), never on `new Date()` and then
// `toISOString()`: that gives the UTC day, which is still yesterday between 12:00 am and 5:30 am in India, so
// "Yesterday" showed the day before yesterday in those hours while a Custom Date for the same day was right.
const ymdParts = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return { y, m, d };
};
const ymdOf = (date: Date) => date.toISOString().slice(0, 10);
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1..12

/** `ymd` moved by whole days. */
export function addDaysIST(ymd: string, days: number): string {
  const { y, m, d } = ymdParts(ymd);
  return ymdOf(new Date(Date.UTC(y, m - 1, d + days)));
}

/** `ymd` moved by whole months, keeping the day of the month (or the month's last day when it is shorter). */
export function addMonthsIST(ymd: string, months: number): string {
  const { y, m, d } = ymdParts(ymd);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const ty = first.getUTCFullYear();
  const tm = first.getUTCMonth() + 1;
  return ymdOf(new Date(Date.UTC(ty, tm - 1, Math.min(d, daysInMonth(ty, tm)))));
}

/** "8 Nov" for a YYYY-MM-DD day (used for the labels of a period). */
export function dayLabelIST(ymd: string): string {
  const { y, m, d } = ymdParts(ymd);
  return `${d} ${new Date(Date.UTC(y, m - 1, d)).toLocaleString("en-IN", { month: "short", timeZone: "UTC" })}`;
}

export function resolveDateRange(filter: string, customStart?: string, customEnd?: string) {
  const today = todayInIndia();
  let start = today;
  let end = today;

  if (filter === "Yesterday") {
    start = end = addDaysIST(today, -1);
  } else if (filter === "Last 7 Days") {
    start = addDaysIST(today, -7);
  } else if (filter === "This Month") {
    start = `${today.slice(0, 8)}01`;
  } else if (filter === "Last Month") {
    const first = addMonthsIST(`${today.slice(0, 8)}01`, -1);
    start = first;
    end = addDaysIST(`${today.slice(0, 8)}01`, -1);
  } else if (filter === "Last 3 Months") {
    start = addMonthsIST(today, -3);
  } else if (filter === "Last Year") {
    start = addMonthsIST(today, -12);
  } else if (filter === "Custom Date" && customStart && customEnd) {
    start = customStart;
    end = customEnd;
  }

  return { start, end };
}

export function isDateInRange(itemDate: string | Date | undefined, start: string, end: string): boolean {
  if (!itemDate) return true;
  const d = new Date(itemDate);
  if (isNaN(d.getTime())) return true;
  const s = new Date(start);
  s.setHours(0, 0, 0, 0);
  const e = new Date(end);
  e.setHours(23, 59, 59, 999);
  return d >= s && d <= e;
}

interface DateRangeFilterProps {
  value: string;
  onChange: (value: string, start?: string, end?: string) => void;
  className?: string;
  size?: "sm" | "default";
  showIcon?: boolean;
  placeholder?: string;
}

export function DateRangeFilter({
  value,
  onChange,
  className = "w-[140px]",
  size = "sm",
  showIcon = false,
  placeholder = "Select Date",
}: DateRangeFilterProps) {
  // Custom range: one calendar, first tap From, second tap To (owner, 2026-11-21, like Petpooja POS).
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [applied, setApplied] = useState<{ from: string; to: string } | null>(null);

  const handleSelectChange = (val: string) => {
    if (val === "Custom Date") {
      setCustomModalOpen(true);
    } else {
      const { start, end } = resolveDateRange(val);
      onChange(val, start, end);
    }
  };

  const handleApplyCustom = (from: string, to: string) => {
    setCustomModalOpen(false);
    setApplied({ from, to });
    onChange("Custom Date", from, to);
  };

  return (
    <>
      <Select value={value} onValueChange={handleSelectChange}>
        <SelectTrigger className={`h-8 text-xs font-semibold bg-slate-50 border-slate-300 text-slate-700 shadow-sm hover:bg-slate-100/80 transition-colors ${className}`}>
          <div className="flex items-center gap-1.5 truncate">
            {showIcon && <CalendarIcon className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
            {value === "Custom Date" && applied ? <span className="truncate">{rangeLabel(applied.from, applied.to)}</span> : <SelectValue placeholder={placeholder} />}
          </div>
        </SelectTrigger>
        <SelectContent className="text-xs">
          {DATE_FILTER_OPTIONS.map((opt) => (
            <SelectItem
              key={opt.value}
              value={opt.value}
              className="text-xs py-1.5 cursor-pointer"
              // Choosing Custom again (already chosen) opens the calendar too.
              onPointerUp={opt.value === "Custom Date" && value === "Custom Date" ? () => setCustomModalOpen(true) : undefined}
            >
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <RangeCalendar
        open={customModalOpen}
        from={applied?.from}
        to={applied?.to}
        onApply={handleApplyCustom}
        onClose={() => setCustomModalOpen(false)}
      />
    </>
  );
}
