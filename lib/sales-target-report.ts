import { billCountsForTarget, billIsForAssignee, lineMatchesTarget } from "@/lib/target-progress";
import { incentiveShares } from "@/lib/incentive-split";
import { normPerson } from "@/lib/lead-share";

/**
 * One Sales Target worked out from the bills (owner, 2026-11-17): what the target is, how much is achieved and how
 * much is left (₹ and units), sale by day for the graph, the other products the salesman sold outside the target,
 * and the incentive he earned on his bills in that time. Always counted fresh from the bills (tax invoices that are
 * not cancelled; credit notes not counted), from the target's start date (its `countFrom`, else the 1st of the month
 * it was given in) up to its due date or today, whichever is earlier. Same matching rules as the live count
 * (lib/target-progress.ts).
 */
export interface SalesTargetReport {
  from: string;
  to: string;
  target: { amount: number; qty: number; product: string; brand: string };
  achieved: { amount: number; qty: number; bills: number };
  remaining: { amount: number; qty: number };
  percent: { amount: number | null; qty: number | null };
  byDay: { date: string; amount: number; qty: number }[];
  other: { name: string; qty: number; amount: number; bills: string[] }[];
  /** The bills counted for the target (its lines only), oldest first: the list behind "bills on target" and the graph. */
  bills: { invoiceNumber: string; date: string; customerName: string; qty: number; amount: number }[];
  otherTotal: { amount: number; qty: number };
  incentive: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The day the target starts counting from: its own `countFrom`, else the 1st of the month it was given in. */
export function targetStart(task: any): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(task?.countFrom || ""))) return task.countFrom;
  const given = String(task?.assignedDate || task?.createdAt || "").slice(0, 7);
  return /^\d{4}-\d{2}$/.test(given) ? `${given}-01` : String(task?.assignedDate || "").slice(0, 10);
}

export function targetEnd(task: any, today: string): string {
  const due = String(task?.dueDate || "").slice(0, 10);
  return due && due < today ? due : today;
}

const countedBill = (b: any) => b && b.type === "tax-invoice" && b.status !== "cancelled" && b.status !== "draft";

export function salesTargetReport(task: any, bills: any[], today: string): SalesTargetReport {
  const from = targetStart(task);
  const to = targetEnd(task, today);
  const hasProduct = !!String(task?.targetProduct || "").trim() || !!String(task?.targetBrand || "").trim();
  const mine = (bills || []).filter((b) => {
    const d = String(b?.date || "").slice(0, 10);
    return countedBill(b) && d >= from && d <= to && billIsForAssignee(b.salesExecutive, task?.assignedStaff);
  });

  const day = new Map<string, { amount: number; qty: number }>();
  const other = new Map<string, { name: string; qty: number; amount: number; bills: string[] }>();
  const billList: SalesTargetReport["bills"] = [];
  let amount = 0;
  let qty = 0;
  let billsCounted = 0;
  let incentive = 0;
  for (const b of mine) {
    const c = billCountsForTarget(task, b);
    if (c.matched) {
      const q = c.qty || 1;
      amount += c.amount;
      qty += q;
      billsCounted++;
      const d = String(b.date).slice(0, 10);
      const e = day.get(d) || { amount: 0, qty: 0 };
      e.amount += c.amount;
      e.qty += q;
      day.set(d, e);
      billList.push({ invoiceNumber: String(b.invoiceNumber || ""), date: d, customerName: String(b.customerName || "").trim(), qty: q, amount: r2(c.amount) });
    }
    if (hasProduct) {
      for (const line of b.items || []) {
        if (lineMatchesTarget(line, task.targetProduct, task.targetBrand)) continue;
        const name = String(line?.itemName || "Product").trim();
        const lq = Number(line?.quantity || line?.qty || 1);
        const la = Number(line?.amount) || (Number(line?.rate) || 0) * lq;
        const e = other.get(name) || { name, qty: 0, amount: 0, bills: [] };
        e.qty += lq;
        e.amount += la;
        const no = String(b.invoiceNumber || "");
        if (no && !e.bills.includes(no)) e.bills.push(no);
        other.set(name, e);
      }
    }
    // His incentive on this bill (his own share when a bill is split between salesmen).
    const who = normPerson(task?.assignedStaff);
    const shares = incentiveShares(b);
    const share = shares.find((s) => normPerson(s.name) === who) || (shares.length === 1 ? shares[0] : null);
    incentive += Number(share?.total) || 0;
  }

  const tAmount = Number(task?.targetAmount) || 0;
  const tQty = Number(task?.targetQty) || 0;
  const otherList = [...other.values()].map((o) => ({ ...o, amount: r2(o.amount) })).sort((a, b) => b.amount - a.amount);
  return {
    from,
    to,
    target: { amount: tAmount, qty: tQty, product: String(task?.targetProduct || "").trim(), brand: String(task?.targetBrand || "").trim() },
    achieved: { amount: r2(amount), qty, bills: billsCounted },
    remaining: { amount: r2(Math.max(0, tAmount - amount)), qty: Math.max(0, tQty - qty) },
    percent: {
      amount: tAmount > 0 ? Math.round((amount / tAmount) * 1000) / 10 : null,
      qty: tQty > 0 ? Math.round((qty / tQty) * 1000) / 10 : null,
    },
    byDay: [...day.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, v]) => ({ date, amount: r2(v.amount), qty: v.qty })),
    other: otherList,
    bills: billList.sort((a, b) => a.date.localeCompare(b.date) || a.invoiceNumber.localeCompare(b.invoiceNumber)),
    otherTotal: { amount: r2(otherList.reduce((t, o) => t + o.amount, 0)), qty: otherList.reduce((t, o) => t + o.qty, 0) },
    incentive: r2(incentive),
  };
}
