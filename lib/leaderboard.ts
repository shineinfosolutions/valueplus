import { normPerson } from "@/lib/lead-share";
import { incentiveShares } from "@/lib/incentive-split";

/**
 * The Staff Leaderboard (owner, 2026-11-18): one row per salesman for the chosen period.
 *  - cancelled and draft bills are left out; a credit note (a return) takes its amount and units off;
 *  - "AMIT SINGH" and "Amit Singh" are one person (normPerson); a bill with no salesman is "No salesman";
 *  - each row carries its bills (for the Bills list), its sale by day (for the graph) and its incentive (his share).
 */
export interface LeaderboardBill {
  invoiceNumber: string;
  date: string;
  customerName: string;
  units: number;
  total: number;
  paid: number;
  creditNote: boolean;
}
export interface LeaderboardRow {
  staffName: string;
  totalSales: number;
  salesAmount: number;
  totalInvoices: number;
  numberOfBills: number;
  unitsSold: number;
  netSales: number;
  totalCollected: number;
  collection: number;
  averageOrderValue: number;
  warrantySales: number;
  incentive: number;
  byDay: { date: string; amount: number }[];
  bills: LeaderboardBill[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
export const NO_SALESMAN = "No salesman";

export function leaderboardRows(invoices: any[]): LeaderboardRow[] {
  const map = new Map<string, LeaderboardRow & { _day: Map<string, number> }>();
  for (const inv of invoices || []) {
    if (!inv || inv.status === "cancelled" || inv.status === "draft") continue;
    if (inv.type === "sales-order" || inv.type === "proforma") continue;
    const credit = inv.type === "credit-note";
    const sign = credit ? -1 : 1;
    const name = String(inv.salesExecutive || "").trim() || NO_SALESMAN;
    const key = normPerson(name) || name.toLowerCase();
    let row = map.get(key);
    if (!row) {
      row = {
        staffName: name,
        totalSales: 0, salesAmount: 0, totalInvoices: 0, numberOfBills: 0, unitsSold: 0, netSales: 0,
        totalCollected: 0, collection: 0, averageOrderValue: 0, warrantySales: 0, incentive: 0, byDay: [], bills: [],
        _day: new Map(),
      };
      map.set(key, row);
    }
    // Show the name as usually written (not in capitals) when both spellings occur.
    if (row.staffName === row.staffName.toUpperCase() && name !== name.toUpperCase()) row.staffName = name;

    const units = (inv.items || []).reduce((t: number, it: any) => t + (Number(it.quantity) || 1), 0) || 1;
    const total = Math.abs(Number(inv.total) || 0);
    const paid = Number(inv.paidAmount) || (inv.status === "paid" ? total : 0);
    const date = String(inv.date || "").slice(0, 10);
    row.totalSales += sign * total;
    row.unitsSold += sign * units;
    row.netSales += sign * Math.abs(Number(inv.taxableAmount) || total - (Number(inv.totalGST) || 0));
    if (!credit) {
      row.totalInvoices += 1;
      row.totalCollected += paid;
      row.warrantySales += Number(inv.extendedWarrantyTotal) || 0;
      const share = incentiveShares(inv).find((s) => normPerson(s.name) === key);
      row.incentive += Number(share?.total) || 0;
    }
    if (date) row._day.set(date, (row._day.get(date) || 0) + sign * total);
    row.bills.push({
      invoiceNumber: String(inv.invoiceNumber || ""),
      date,
      customerName: String(inv.customerName || "").trim(),
      units: sign * units,
      total: sign * total,
      paid: credit ? 0 : paid,
      creditNote: credit,
    });
  }
  return [...map.values()]
    .map(({ _day, ...r }) => ({
      ...r,
      totalSales: r2(r.totalSales),
      salesAmount: r2(r.totalSales),
      numberOfBills: r.totalInvoices,
      netSales: r2(r.netSales),
      totalCollected: r2(r.totalCollected),
      collection: r2(r.totalCollected),
      incentive: r2(r.incentive),
      averageOrderValue: r.totalInvoices > 0 ? Math.round(r.totalSales / r.totalInvoices) : 0,
      byDay: [..._day.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, amount]) => ({ date: d, amount: r2(amount) })),
      bills: r.bills.sort((a, b) => a.date.localeCompare(b.date) || a.invoiceNumber.localeCompare(b.invoiceNumber)),
    }))
    .sort((a, b) => b.totalSales - a.totalSales);
}
