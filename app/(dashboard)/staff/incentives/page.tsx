"use client";

import React, { useState, useMemo } from "react";
import { incentiveShares, shareOf } from "@/lib/incentive-split";
import { normPerson } from "@/lib/lead-share";
import { isOnsitego, ONSITEGO_INCENTIVE_RATE } from "@/lib/onsitego";

/** One product line of a bill as this screen shows it: what was sold, for how much, and the incentive on it. */
function lineView(inv: any, l: any) {
  const qty = Number(l.quantity ?? l.qty) || 1;
  const amount = Number(l.amount) || Math.max(0, ((Number(l.rate) || 0) - (Number(l.discount) || 0)) * qty);
  const onsitego = isOnsitego(l.extendedWarrantyProvider) ? (Number(l.extendedWarrantyAmount) || 0) * ONSITEGO_INCENTIVE_RATE : 0;
  return {
    name: l.itemName || l.name || "Product",
    code: l.vpCode || l.itemCode || "",
    qty,
    amount,
    incentive: (Number(l.incentiveEarned) || 0) + onsitego,
    warranty: Number(l.extendedWarrantyAmount) > 0 ? `${l.extendedWarrantyProvider || "Warranty"} ₹${Number(l.extendedWarrantyAmount).toLocaleString("en-IN")}` : "",
    salesman: String(l.salesExecutive || inv.salesExecutive || ""),
  };
}
import { PageShell } from "@/components/shared/page-shell";
import { useQuery } from "@tanstack/react-query";
import {
  Award, TrendingUp, DollarSign, Users, Calendar,
  Search, Filter, Receipt, ChevronRight, ShieldCheck, Sparkles, Trophy, User
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import ValueplusInvoice from "@/app/invoice/page";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useSession } from "next-auth/react";
import { TableShimmer, MetricCardsShimmer } from "@/components/shared/shimmer-skeleton";
import { ExportMenu } from "@/components/shared/ExportMenu";
import { StaffIncentivePanel } from "@/components/staff/StaffIncentivePanel";

export default function SalesIncentivesPage() {
  const { data: session } = useSession();
  const userRole = ((session?.user as any)?.role || "admin").toLowerCase();
  const currentUserName = session?.user?.name || "Sales Executive";
  // Salesmen, cashiers and managers see only their own incentive; the Admin (and HR) see everybody's, person by person.
  const isIndividualSalesman = ["salesman", "cashier", "sales", "manager"].includes(userRole);

  const [search, setSearch] = useState("");
  const [selectedStaff, setSelectedStaff] = useState(isIndividualSalesman ? currentUserName : "all");
  const [viewInvoice, setViewInvoice] = useState<any | null>(null);

  // Fetch all invoices
  const { data: invoices = [], isLoading } = useQuery({
    queryKey: ["invoices"],
    queryFn: async () => {
      const res = await fetch("/api/invoices");
      const json = await res.json();
      return json.success ? json.data : [];
    }
  });

  // Earned / paid / left to pay per staff member (the same figures as Staff Directory), for the Admin and Manager.
  const canSeeAccounts = ["admin", "superadmin", "manager"].includes(userRole);
  const isAdminUser = ["admin", "superadmin"].includes(userRole);
  const { data: accounts = [] } = useQuery({
    queryKey: ["staff-overview", "list"],
    queryFn: async () => {
      const json = await (await fetch("/api/staff/overview")).json();
      return json.success ? (json.data as any[]) : [];
    },
    enabled: canSeeAccounts,
  });
  const accountOf = (name: string) => (accounts as any[]).find((a) => normPerson(a.name) === normPerson(name)) || null;
  const [panelOf, setPanelOf] = useState<any | null>(null);

  // Calculate incentive aggregation
  const staffSummary = useMemo(() => {
    const map: Record<string, {
      name: string;
      totalInvoices: number;
      totalSales: number;
      totalUnits: number;
      totalIncentive: number;
      invoices: any[];
    }> = {};

    invoices.forEach((inv: any) => {
      if (inv.type === "credit-note") return; // exclude credit notes
      // One row per salesman with a part in the bill (a shared lead's bill has more than one).
      for (const share of incentiveShares(inv)) {
      const exec = (share.name || "Counter / Direct").trim();
      // One row per person however the name was typed on the bill ("AMIT SINGH" and "Amit Singh" are the same man).
      const key = normPerson(exec) || exec.toLowerCase();

      // If individual salesman, skip invoices not belonging to them
      // Each person sees only his own incentive: the full name must match (a first name alone would also pick up
      // another "Amit").
      if (isIndividualSalesman && normPerson(share.name) !== normPerson(currentUserName)) return;

      if (!map[key]) {
        map[key] = {
          name: exec,
          totalInvoices: 0,
          totalSales: 0,
          totalUnits: 0,
          totalIncentive: 0,
          invoices: []
        };
      }

      // Show the name as it is usually written (not in capitals) when both spellings occur.
      if (map[key].name === map[key].name.toUpperCase() && exec !== exec.toUpperCase()) map[key].name = exec;
      map[key].totalInvoices += 1;
      map[key].totalSales += share.amount;
      map[key].totalUnits += share.units;
      map[key].totalIncentive += share.total;
      map[key].invoices.push(inv);
      }
    });

    return Object.values(map).sort((a, b) => b.totalIncentive - a.totalIncentive);
  }, [invoices, isIndividualSalesman, currentUserName]);

  // Filtered Invoices
  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv: any) => {
      if (inv.type === "credit-note") return false;
      const exec = (inv.salesExecutive || "").toLowerCase();
      const num = (inv.invoiceNumber || "").toLowerCase();
      const cust = (inv.customerName || "").toLowerCase();
      const q = search.toLowerCase();

      // If individual salesman, only return the bills he has a part in (his own, or his lines on a shared bill)
      if (isIndividualSalesman && !shareOf(inv, currentUserName)) return false;

      const people = incentiveShares(inv).map((sh) => sh.name || "Counter / Direct");
      const matchesSearch = !search || exec.includes(q) || num.includes(q) || cust.includes(q) || people.some((n) => n.toLowerCase().includes(q));
      const matchesStaff = selectedStaff === "all" || people.some((n) => normPerson(n) === normPerson(selectedStaff));

      return matchesSearch && matchesStaff;
    });
  }, [invoices, search, selectedStaff, isIndividualSalesman, currentUserName]);

  // A bill's incentive as this screen shows it: the salesman's own part for him (or the chosen staff's part), the whole
  // bill's incentive otherwise.
  const billIncentiveFor = (inv: any) => {
    const who = isIndividualSalesman ? currentUserName : selectedStaff !== "all" ? selectedStaff : "";
    if (who) return shareOf(inv, who)?.total ?? 0;
    return incentiveShares(inv).reduce((t, sh) => t + sh.total, 0);
  };

  // Overall KPIs
  const totalIncentivePaid = useMemo(() => {
    return staffSummary.reduce((acc, s) => acc + s.totalIncentive, 0);
  }, [staffSummary]);

  const totalStaffRevenue = useMemo(() => {
    return staffSummary.reduce((acc, s) => acc + s.totalSales, 0);
  }, [staffSummary]);

  const topPerformer = staffSummary[0] || null;

  return (
    <PageShell
      title={isIndividualSalesman ? "My Sales Incentives & Commission Ledger" : "Salesperson Incentives Master"}
      subtitle={
        isIndividualSalesman
          ? `Personal incentive wallet, commission earned per invoice, and target performance for ${currentUserName}.`
          : "Super Admin & HR View: Track sales commission, commission earned per invoice, floor-price unlocks, and top performers across all branches."
      }
      breadcrumbs={[{ label: isIndividualSalesman ? "My Panel" : "Staff & Operations" }, { label: "Sales Incentives" }]}
      actions={
        <ExportMenu
          size="sm"
          className="border-slate-300 font-semibold gap-1.5"
          title={isIndividualSalesman ? "My Sales Incentives" : "Salesperson Incentives Report"}
          subtitle={`${filteredInvoices.length} invoices`}
          data={filteredInvoices.map((inv: any) => ({
            InvoiceNumber: inv.invoiceNumber,
            Date: formatDate(inv.date),
            SalesExecutive: inv.salesExecutive || "N/A",
            CustomerName: inv.customerName,
            ProductsSold: (inv.items || []).map((l: any) => { const v = lineView(inv, l); return `${v.name} x${v.qty} (Rs ${Math.round(v.amount)})`; }).join("; "),
            TotalBillAmount: inv.total,
            SalespersonIncentive: billIncentiveFor(inv),
            OnsitegoIncentive: Number(inv.onsitegoIncentive) || 0,
            AdminPINUsed: inv.adminOverridePinUsed ? "YES" : "NO",
            PaymentMode: inv.paymentMode
          }))}
          filename={isIndividualSalesman ? "my_sales_incentives" : "salesperson_incentives_report"}
        />
      }
    >
      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {isIndividualSalesman ? "My Total Earned Incentive" : "Total Incentive Pool"}
            </p>
            <h3 className="text-2xl font-black text-emerald-600 mt-1">{formatCurrency(totalIncentivePaid)}</h3>
            <p className="text-[11px] text-slate-500 mt-1 font-medium">
              {isIndividualSalesman ? "Credited to your monthly payout" : "Across all store sales staff"}
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
            <Award className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {isIndividualSalesman ? "My Gross Sales Generated" : "Staff Driven Revenue"}
            </p>
            <h3 className="text-2xl font-black text-[#3F63AD] mt-1">{formatCurrency(totalStaffRevenue)}</h3>
            <p className="text-[11px] text-slate-500 mt-1 font-medium">Delivered sales volume</p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-[#3F63AD]">
            <TrendingUp className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {isIndividualSalesman ? "My Total Sold Units" : "Top Incentive Earner"}
            </p>
            <h3 className="text-lg font-black text-amber-900 mt-1 truncate max-w-[170px]">
              {isIndividualSalesman ? `${topPerformer?.totalUnits || 0} Appliances` : topPerformer?.name || "None"}
            </h3>
            <p className="text-[11px] text-amber-700 mt-1 font-bold">
              {isIndividualSalesman ? "Qualifying target products" : `${formatCurrency(topPerformer?.totalIncentive || 0)} earned`}
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
            <Trophy className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {isIndividualSalesman ? "My Closed Invoices" : "Total Sales Invoices"}
            </p>
            <h3 className="text-2xl font-black text-slate-800 mt-1">{filteredInvoices.length}</h3>
            <p className="text-[11px] text-slate-500 mt-1 font-medium">Billed with executive tracking</p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
            <Receipt className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Staff Incentive Summary / Personal Scorecard */}
      <div className="bg-gradient-to-r from-[#1B2537] to-[#253959] text-white p-6 rounded-2xl shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-amber-400" />
            <h3 className="font-extrabold text-base tracking-wide">
              {isIndividualSalesman ? `Personal Incentive Scorecard: ${currentUserName}` : "Sales Executive Incentive Leaderboard"}
            </h3>
          </div>
          <span className="text-xs bg-white/10 px-3 py-1 rounded-full text-slate-200 font-semibold border border-white/10">
            Live Commission Status
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 pt-2">
          {staffSummary.map((staff, idx) => {
            const acc = accountOf(staff.name);
            return (
            <div
              key={staff.name}
              role="button"
              tabIndex={0}
              onClick={() => setPanelOf(staff)}
              onKeyDown={(e) => e.key === "Enter" && setPanelOf(staff)}
              title="See the bills, payments and what is left to pay"
              className={cn(
                "p-4 rounded-xl border transition-all relative overflow-hidden cursor-pointer",
                idx === 0
                  ? "bg-amber-500/15 border-amber-400/40 shadow-lg"
                  : "bg-white/5 border-white/10 hover:bg-white/10"
              )}
            >
              {idx === 0 && (
                <div className="absolute top-2 right-2 flex items-center gap-1 text-[10px] font-black text-amber-400 uppercase bg-amber-400/20 px-2 py-0.5 rounded-full">
                  <Sparkles className="w-3 h-3" /> Top #1
                </div>
              )}
              <p className="text-sm font-black text-white truncate max-w-[160px]">{staff.name}</p>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-xs text-slate-400">Earned:</span>
                <span className="text-lg font-black text-emerald-400">{formatCurrency(staff.totalIncentive)}</span>
              </div>
              {acc && (
                <div className="mt-1 flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-sky-300">Paid {formatCurrency(acc.received || 0)}</span>
                  <span className={(acc.balance || 0) > 0 ? "text-rose-300" : "text-slate-400"}>Left {formatCurrency(acc.balance || 0)}</span>
                </div>
              )}
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-300 font-mono">
                <span>{staff.totalInvoices} Invoices</span>
                <span>{formatCurrency(staff.totalSales)} Sales</span>
              </div>
            </div>
            );
          })}
        </div>
      </div>

      {/* Invoice Commission Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden space-y-4 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
          <div>
            <h3 className="font-extrabold text-slate-900 text-base">
              {isIndividualSalesman ? "My Itemized Sales Commission Ledger" : "Itemized Sales Commission Ledger"}
            </h3>
            <p className="text-xs text-slate-500">
              {isIndividualSalesman
                ? `Showing ${filteredInvoices.length} invoices closed by ${currentUserName}`
                : "Commission breakdown per invoice based on target rules"}
            </p>
          </div>

          {/* Search */}
          <div className="flex items-center gap-2">
            <div className="relative w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Search Invoice # or Customer..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b text-slate-600 uppercase font-bold">
              <tr>
                <th className="p-3 text-left">Invoice No & Date</th>
                <th className="p-3 text-left">Customer Name</th>
                <th className="p-3 text-left">Products Sold (Qty · Amount · Incentive)</th>
                {!isIndividualSalesman && <th className="p-3 text-left">Sales Executive</th>}
                <th className="p-3 text-right">Invoice Total (₹)</th>
                <th className="p-3 text-center">Floor-Price Override</th>
                <th className="p-3 text-right">Incentive Earned (₹)</th>
                <th className="p-3 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr><td colSpan={8} className="p-0"><TableShimmer rows={6} cols={8} /></td></tr>
              ) : filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    <Award className="w-8 h-8 mx-auto text-amber-500 mb-1 opacity-60" />
                    <p className="font-bold text-slate-700">No Invoices Found</p>
                    <p className="text-[11px] text-slate-400">Invoices billed with this salesperson will appear here with calculated incentives.</p>
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv: any) => {
                  const incAmount = billIncentiveFor(inv);
                  return (
                    <tr key={inv._id || inv.id} className="hover:bg-slate-50 transition-colors">
                      <td className="p-3 font-mono font-bold">
                        <button
                          type="button"
                          onClick={() => setViewInvoice(inv)}
                          className="text-[#30539C] underline decoration-dotted underline-offset-2 hover:decoration-solid"
                          title="Open this invoice"
                        >
                          {inv.invoiceNumber}
                        </button>
                        <span className="block text-[10px] font-sans font-normal text-slate-400">{formatDate(inv.date)}</span>
                      </td>

                      <td className="p-3 font-medium text-slate-900">
                        {inv.customerName}
                        {inv.customerPhone && (
                          <span className="block text-[10px] text-slate-400 font-mono">+91 {inv.customerPhone}</span>
                        )}
                      </td>

                      <td className="p-3 min-w-[260px]">
                        {(inv.items || []).map((l: any, k: number) => {
                          const v = lineView(inv, l);
                          const who = isIndividualSalesman ? currentUserName : selectedStaff !== "all" ? selectedStaff : "";
                          const notMine = !!who && normPerson(v.salesman) !== normPerson(who);
                          return (
                            <div key={k} className={cn("py-0.5", notMine && "opacity-50")}>
                              <p className="text-[11px] font-semibold text-slate-800 leading-snug">
                                {v.name} <span className="font-mono text-slate-500">× {v.qty}</span>
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {v.code && <span className="font-mono">{v.code} · </span>}
                                {formatCurrency(v.amount)}
                                {v.incentive > 0 && <span className="text-emerald-700 font-bold"> · +{formatCurrency(v.incentive)}</span>}
                                {v.warranty && <span> · {v.warranty}</span>}
                                {notMine && <span className="text-indigo-600"> · {v.salesman}&apos;s</span>}
                              </p>
                            </div>
                          );
                        })}
                      </td>

                      {!isIndividualSalesman && (
                        <td className="p-3 font-semibold text-slate-700">
                          {inv.salesExecutive || "Counter / Direct"}
                        </td>
                      )}

                      <td className="p-3 text-right font-mono font-bold text-slate-900">
                        {formatCurrency(Number(inv.total) || 0)}
                      </td>

                      <td className="p-3 text-center">
                        {inv.adminOverridePinUsed ? (
                          <Badge variant="warning" className="text-[9.5px] font-bold">
                            PIN OVERRIDE
                          </Badge>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-medium">Standard</span>
                        )}
                      </td>

                      <td className="p-3 text-right font-mono font-bold text-emerald-600 text-sm">
                        {incAmount > 0 ? `+${formatCurrency(incAmount)}` : "—"}
                      </td>

                      <td className="p-3 text-center">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setViewInvoice(inv)}
                          className="h-7 px-2 text-[11px] font-bold text-[#30539C] hover:bg-blue-50"
                        >
                          View Bill
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* INVOICE PREVIEW MODAL */}
      <Dialog open={!!viewInvoice} onOpenChange={() => setViewInvoice(null)}>
        <DialogContent className="max-w-4xl p-0 overflow-y-auto rounded-2xl max-h-[90vh] overflow-y-auto">
          {viewInvoice && <ValueplusInvoice invoiceData={viewInvoice} onBack={() => setViewInvoice(null)} />}
        </DialogContent>
      </Dialog>
      {panelOf && (
        <StaffIncentivePanel
          name={panelOf.name}
          userId={accountOf(panelOf.name)?._id || null}
          isAdmin={isAdminUser}
          canSeeAccount={canSeeAccounts}
          fallbackBills={panelOf.invoices.map((inv: any) => {
            const sh = shareOf(inv, panelOf.name);
            return { invoiceNumber: inv.invoiceNumber, date: inv.date, customerName: inv.customerName, total: sh?.amount ?? (Number(inv.total) || 0), incentive: sh?.total ?? 0 };
          })}
          onClose={() => setPanelOf(null)}
        />
      )}
    </PageShell>
  );
}
