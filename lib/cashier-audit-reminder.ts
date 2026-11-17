import { istToday } from "@/lib/ist";
import connectToDatabase from "@/lib/db";
import ScheduledRun from "@/models/ScheduledRun";
import Attendance from "@/models/Attendance";
import User from "@/models/User";
import { notifyAssignee } from "@/lib/notify";
import { CASHIER_ROLES, REMINDERS_FROM_MIN, REMINDER_EVERY_MIN, checkoutPending, isReminderSlot, istMinutes } from "@/lib/cashier-checkout";

/**
 * From 8:50 PM India time, every 30 minutes (8:50, 9:20, 9:50 ...): each cashier still at work today (checked in,
 * not checked out) is told what is still pending before checkout: the Electronic / Mobile stock audit and the cash
 * audit. Nothing is sent once everything is done. Each slot runs once (ScheduledRun), however often the cron fires.
 */
export async function sendCashierAuditReminders(at: Date = new Date()) {
  if (!isReminderSlot(at)) return { sent: 0, reason: "not a reminder slot" };
  await connectToDatabase();
  const day = istToday();
  const slot = Math.floor((istMinutes(at) - REMINDERS_FROM_MIN) / REMINDER_EVERY_MIN);
  const earlier = await ScheduledRun.findOneAndUpdate(
    { key: `cashier-audit:${day}:${slot}` },
    { $setOnInsert: { ranAt: at, createdAt: at, updatedAt: at } },
    { upsert: true, new: false, timestamps: false }
  );
  if (earlier) return { sent: 0, reason: "already sent for this slot" };

  const pending = await checkoutPending(day);
  if (pending.length === 0) return { sent: 0, reason: "all audits done" };

  // Everyone with the cashier's duties: the cashier role, or "Cashier" in the designation (lib/cashier-duty.ts).
  const dutyUsers: any[] = await User.find({
    status: { $ne: "inactive" },
    $or: [{ role: { $in: CASHIER_ROLES } }, { designation: { $regex: /cashier/i } }],
  })
    .select("name")
    .lean();
  const names = dutyUsers.map((u) => u.name).filter(Boolean);
  const atWork: any[] = await Attendance.find({
    date: day,
    $or: [{ staffRole: { $in: CASHIER_ROLES } }, { staffName: { $in: names } }],
    checkInTime: { $nin: [null, "", "--"] },
    $and: [{ $or: [{ checkOutTime: { $exists: false } }, { checkOutTime: { $in: [null, "", "--"] } }] }],
  })
    .select("staffName userId staffId")
    .lean();

  let sent = 0;
  for (const c of atWork) {
    await notifyAssignee(c.staffName, c.userId || c.staffId || undefined, {
      type: "general",
      title: "Audits pending before checkout",
      message: `Still pending today: ${pending.join(", ")}. You cannot check out until they are done.`,
      link: pending.includes("cash audit") ? "/dashboard?cashAudit=tonight" : "/inventory/audit",
      createdBy: "System",
    });
    sent++;
  }
  return { sent, pending };
}
