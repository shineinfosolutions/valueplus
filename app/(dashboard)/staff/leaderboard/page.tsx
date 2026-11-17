"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageShell } from "@/components/shared/page-shell";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DateRangeFilter, resolveDateRange } from "@/components/shared/date-range-filter";
import { ExportMenu } from "@/components/shared/ExportMenu";
import { Search, Trophy } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { StaffFilter, useStaffParam, sameStaff } from "@/components/shared/StaffFilter";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { BillLink, TargetCard, dayLabel } from "@/components/staff/SalesTargetCard";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Award } from "lucide-react";

/** One person's performance: their sales targets (with the graph and bills), their incentive, their sale by day. */
function StaffPanel({ row, period, onClose }: { row: any; period: { start: string; end: string }; onClose: () => void }) {
  const { data: targets = [], isLoading } = useQuery({
    queryKey: ["sales-targets", "staff", row.staffName],
    queryFn: async () => {
      const json = await (await fetch(`/api/sales-targets?staff=${encodeURIComponent(row.staffName)}`)).json();
      const me = String(row.staffName).trim().toLowerCase();
      return json.success ? (json.data as any[]).filter((t) => String(t.assignedStaff).trim().toLowerCase() === me) : [];
    },
  });
  const chart = (row.byDay || []).map((d: any) => ({ day: dayLabel(d.date), amount: d.amount }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row.staffName}</DialogTitle>
          <DialogDescription>
            {dayLabel(period.start)} to {dayLabel(period.end)}: {row.totalInvoices} bills · {formatCurrency(row.totalSales)} sales · {row.unitsSold} units
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">
              <Award className="h-3.5 w-3.5" /> Sales incentive in this period: {formatCurrency(row.incentive || 0)}
            </span>
            <a href="/staff/incentives" className="text-xs font-bold text-[#30539C] hover:underline">Open Sales Incentives →</a>
          </div>

          <div>
            <p className="mb-1 text-xs font-black uppercase text-slate-600">Sales targets</p>
            {isLoading ? (
              <p className="text-xs text-slate-500">Loading targets...</p>
            ) : targets.length === 0 ? (
              <p className="rounded-lg border bg-slate-50 p-3 text-xs text-slate-500">No sales target given to {row.staffName}.</p>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {targets.map((t: any) => (
                  <TargetCard key={t._id} t={t} />
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="mb-1 text-xs font-black uppercase text-slate-600">Sales by day in this period</p>
            <div className="h-48 w-full rounded-xl border p-2">
              {chart.length === 0 ? (
                <p className="flex h-full items-center justify-center text-xs text-slate-400">No sale in this period.</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} width={44} tickFormatter={(v) => (v >= 100000 ? `${(v / 100000).toFixed(1)}L` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                    <Tooltip formatter={(v: any) => [formatCurrency(Number(v)), "Sales"]} />
                    <Bar dataKey="amount" fill="#3F63AD" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One person's bills in the period; each bill number opens the invoice. */
function BillsDialog({ row, onClose }: { row: any; onClose: () => void }) {
  const bills: any[] = row.bills || [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row.staffName}: {row.totalInvoices} bills · {formatCurrency(row.totalSales)}</DialogTitle>
          <DialogDescription>Click a bill number to open the invoice. A credit note (return) is taken off the sales.</DialogDescription>
        </DialogHeader>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
              <tr>
                <th className="p-2 text-left">Bill</th>
                <th className="p-2 text-left">Date</th>
                <th className="p-2 text-left">Customer</th>
                <th className="p-2 text-right">Units</th>
                <th className="p-2 text-right">Amount</th>
                <th className="p-2 text-right">Collected</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {bills.map((b) => (
                <tr key={`${b.invoiceNumber}-${b.date}`} className={b.creditNote ? "bg-rose-50/50" : ""}>
                  <td className="p-2"><BillLink no={b.invoiceNumber} />{b.creditNote && <span className="ml-1 text-[10px] text-rose-700">return</span>}</td>
                  <td className="p-2 whitespace-nowrap">{dayLabel(b.date)}</td>
                  <td className="p-2">{b.customerName || "—"}</td>
                  <td className="p-2 text-right font-mono">{b.units}</td>
                  <td className="p-2 text-right font-mono">{formatCurrency(b.total)}</td>
                  <td className="p-2 text-right font-mono text-emerald-700">{formatCurrency(b.paid)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 font-bold">
              <tr>
                <td className="p-2" colSpan={3}>Total</td>
                <td className="p-2 text-right font-mono">{row.unitsSold}</td>
                <td className="p-2 text-right font-mono">{formatCurrency(row.totalSales)}</td>
                <td className="p-2 text-right font-mono">{formatCurrency(row.totalCollected)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface StaffRow {
  staffName: string;
  totalSales: number;
  totalInvoices: number;
  totalCollected: number;
  unitsSold: number;
  netSales: number;
  averageOrderValue: number;
  warrantySales: number;
}

export default function StaffLeaderboardPage() {
  const [dateFilter, setDateFilter] = useState("This Month");
  const [dateRange, setDateRange] = useState(() => resolveDateRange("This Month"));
  const [search, setSearch] = useState("");
  // The person whose bills / performance panel is open.
  const [billsOf, setBillsOf] = useState<any | null>(null);
  const [panelOf, setPanelOf] = useState<any | null>(null);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["staff-leaderboard", dateRange.start, dateRange.end],
    queryFn: async () => {
      const res = await fetch(`/api/reports/performance?view=leaderboard&startDate=${dateRange.start}&endDate=${dateRange.end}`);
      const json = await res.json();
      return json.success ? (json.data as StaffRow[]) : [];
    },
  });

  const totals = useMemo(
    () => ({
      sales: rows.reduce((t, r) => t + (r.totalSales || 0), 0),
      bills: rows.reduce((t, r) => t + (r.totalInvoices || 0), 0),
      collected: rows.reduce((t, r) => t + (r.totalCollected || 0), 0),
    }),
    [rows]
  );

  // Staff-wise view (`?staff=`); the rank shown is still the person's place among everyone.
  const [staffFilter, setStaffFilter] = useStaffParam("staff");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .map((r, i) => ({ ...r, rank: i + 1 }))
      .filter((r) => (!q || r.staffName.toLowerCase().includes(q)) && sameStaff(r.staffName, staffFilter));
  }, [rows, search, staffFilter]);

  return (
    <PageShell
      title="Staff Leaderboard"
      subtitle="Every sales executive ranked by billed sales revenue"
      breadcrumbs={[{ label: "Staff" }, { label: "Leaderboard" }]}
      actions={
        <ExportMenu
          title="Staff Leaderboard"
          subtitle={`${dateRange.start} to ${dateRange.end}`}
          data={filtered.map((r) => ({
            Rank: r.rank,
            Staff: r.staffName,
            Bills: r.totalInvoices,
            "Units Sold": r.unitsSold,
            "Sales (₹)": r.totalSales,
            "Collected (₹)": r.totalCollected,
            "Average Bill (₹)": r.averageOrderValue,
          }))}
          filename="staff-leaderboard"
        />
      }
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Staff with sales", value: rows.length },
          { label: "Bills", value: totals.bills },
          { label: "Sales", value: formatCurrency(totals.sales) },
          { label: "Collected", value: formatCurrency(totals.collected) },
        ].map((s) => (
          <div key={s.label} className="metric-card">
            <p className="text-2xl font-bold">{s.value}</p>
            <p className="text-xs text-muted-foreground mt-1">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="data-table-container">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder="Search staff..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <StaffFilter value={staffFilter} onChange={setStaffFilter} roles={["salesman", "sales", "manager", "cashier"]} className="w-48 h-10" />
          <DateRangeFilter
            value={dateFilter}
            onChange={(val, s, e) => {
              setDateFilter(val);
              if (s && e) setDateRange({ start: s, end: e });
            }}
            className="w-40"
            showIcon={true}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase w-14">Rank</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase">Staff</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Bills</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Units</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Sales</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Collected</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Avg bill</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase w-40">Share of sales</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">Loading…</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">No staff sales recorded for this period</td></tr>
              ) : (
                filtered.map((r) => {
                  const share = totals.sales > 0 ? (r.totalSales / totals.sales) * 100 : 0;
                  return (
                    <tr key={r.staffName} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <span className={cn("inline-flex w-7 h-7 rounded-full items-center justify-center text-xs font-black", r.rank === 1 ? "bg-amber-100 text-amber-800" : "bg-slate-200 text-slate-700")}>
                          {r.rank === 1 ? <Trophy className="w-3.5 h-3.5" /> : `#${r.rank}`}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold">
                        <button type="button" onClick={() => setPanelOf(r)} className="text-left underline decoration-dotted decoration-slate-300 hover:text-[#3F63AD]" title="Targets, graph and incentive">
                          {r.staffName}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button type="button" onClick={() => setBillsOf(r)} title="See the bills">
                          <Badge variant="outline" className="font-mono cursor-pointer hover:bg-slate-100">{r.totalInvoices}</Badge>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">{r.unitsSold}</td>
                      <td className="px-4 py-3 text-right font-bold text-[#3F63AD] font-mono">{formatCurrency(r.totalSales)}</td>
                      <td className="px-4 py-3 text-right font-mono text-emerald-700">{formatCurrency(r.totalCollected)}</td>
                      <td className="px-4 py-3 text-right font-mono">{formatCurrency(r.averageOrderValue)}</td>
                      <td className="px-4 py-3">
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full bg-[#3F63AD]" style={{ width: `${Math.min(100, share)}%` }} />
                        </div>
                        <p className="text-[10px] text-muted-foreground mt-0.5">{share.toFixed(1)}%</p>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      {billsOf && <BillsDialog row={billsOf} onClose={() => setBillsOf(null)} />}
      {panelOf && <StaffPanel row={panelOf} period={dateRange} onClose={() => setPanelOf(null)} />}
    </PageShell>
  );
}
