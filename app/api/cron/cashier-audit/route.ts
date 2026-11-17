import { NextResponse } from "next/server";
import { sendCashierAuditReminders } from "@/lib/cashier-audit-reminder";

export const dynamic = "force-dynamic";

/**
 * Called by the Cloudflare cron every 5 minutes (worker.ts); it only sends at 8:50 PM, 9:20, 9:50 ... India time
 * (lib/cashier-audit-reminder.ts). Outside the sign-in check, so it proves itself with the server's own secret.
 */
export async function GET(req: Request) {
  const key = req.headers.get("x-cron-key") || "";
  const secret = process.env.NEXTAUTH_SECRET || "";
  if (!secret || key !== secret) return NextResponse.json({ success: false, error: "Not allowed" }, { status: 401 });
  const result = await sendCashierAuditReminders();
  return NextResponse.json({ success: true, ...result });
}
