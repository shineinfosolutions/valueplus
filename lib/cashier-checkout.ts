import { istToday } from "@/lib/ist";
import connectToDatabase from "@/lib/db";
import DayClose from "@/models/DayClose";
import InventoryAudit from "@/models/InventoryAudit";

/**
 * The cashier's evening (owner, 2026-11-17):
 *  - from 8:30 PM the cash audit (day-close) of TODAY can be done the same night (before, a day could only be closed
 *    the next morning). It stays optional until checkout: the Sales / Cash lock is still only for past days;
 *  - a cashier cannot check out until today's cash audit and today's Electronic and Mobile stock audits are finished,
 *    unless the Admin allows that one checkout (with a reason);
 *  - from 8:50 PM, every 30 minutes, the cashiers are reminded of what is still pending.
 */
export const TONIGHT_CASH_AUDIT_FROM_MIN = 20 * 60 + 30; // 8:30 PM IST
export const REMINDERS_FROM_MIN = 20 * 60 + 50; // 8:50 PM IST
export const REMINDER_EVERY_MIN = 30;

/** Minutes past midnight, India time, now (or at `at`). */
export function istMinutes(at: Date = new Date()): number {
  const ist = new Date(at.getTime() + 5.5 * 3600 * 1000);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

/** Today's date when tonight's cash audit may be done now (8:30 PM onwards), else null. */
export function tonightWindowDate(at: Date = new Date()): string | null {
  return istMinutes(at) >= TONIGHT_CASH_AUDIT_FROM_MIN ? istToday() : null;
}

/** Is this a reminder slot: 8:50 PM, 9:20, 9:50 ... (the 5-minute cron run that falls in the slot's first 5 minutes)? */
export function isReminderSlot(at: Date = new Date()): boolean {
  const m = istMinutes(at);
  if (m < REMINDERS_FROM_MIN) return false;
  return (m - REMINDERS_FROM_MIN) % REMINDER_EVERY_MIN < 5;
}

/**
 * What still has to be done today before a cashier may check out. Read from MongoDB (it decides whether a write — the
 * checkout — is allowed), never from the D1 copy.
 */
export async function checkoutPending(date: string = istToday()): Promise<string[]> {
  await connectToDatabase();
  const [closed, electronic, mobile] = await Promise.all([
    DayClose.findOne({ date }).select("_id").lean(),
    InventoryAudit.findOne({ auditDate: date, kind: "electronic" }).sort({ createdAt: -1 }).select("status").lean(),
    InventoryAudit.findOne({ auditDate: date, kind: "mobile" }).sort({ createdAt: -1 }).select("status").lean(),
  ]);
  const finished = (a: any) => !!a && a.status !== "In Progress";
  const pending: string[] = [];
  if (!finished(electronic)) pending.push("Electronic stock audit");
  if (!finished(mobile)) pending.push("Mobile stock audit");
  if (!closed) pending.push("cash audit");
  return pending;
}

export const CASHIER_ROLES = ["cashier"];
