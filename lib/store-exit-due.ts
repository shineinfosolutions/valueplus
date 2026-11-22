/**
 * A bill with money still due from the customer is not taken out of the store until the Admin approves it (owner,
 * 2026-11-22): Immediate Handover, taking goods out and the Scan button. A finance bill's balance is owed by the
 * finance company, not the customer, so it does not count (as on the Dues list). The approval is kept on the bill as
 * storeExit.dueApproval = { status, amount, requestedBy, requestedAt, decidedBy, decidedAt, note }.
 */
import { isFinanceInvoice } from "@/lib/payment-modes";

export type DueApprovalStatus = "pending" | "approved" | "rejected";
export interface DueApproval {
  status: DueApprovalStatus;
  amount: number;
  requestedBy?: string;
  requestedAt?: string | Date;
  decidedBy?: string;
  decidedAt?: string | Date;
  note?: string;
}

/** What the customer still owes on the bill (0 on a finance bill). */
export function customerDue(inv: any): number {
  if (!inv || isFinanceInvoice(inv)) return 0;
  return Math.max(0, Math.round((Number(inv.balanceAmount) || 0) * 100) / 100);
}

/** True when the goods may not leave yet: money due and no Admin approval for at least that amount. */
export function dueBlocked(inv: any): boolean {
  const due = customerDue(inv);
  if (due <= 0) return false;
  const a: DueApproval | undefined = inv?.storeExit?.dueApproval;
  return !(a && a.status === "approved" && (Number(a.amount) || 0) >= due - 0.5);
}

/** "Full paid" / "Due ₹2,000 (approved by Admin)" for the WhatsApp group message. */
export function amountStatusText(due: number, approval?: DueApproval | null): string {
  if (!(due > 0)) return "Full paid";
  const amt = `₹${Math.round(due).toLocaleString("en-IN")}`;
  return approval?.status === "approved" ? `Due ${amt} (approved by ${approval.decidedBy || "Admin"})` : `Due ${amt}`;
}
