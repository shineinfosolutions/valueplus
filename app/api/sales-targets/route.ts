import { NextResponse } from "next/server";
import { getActor } from "@/lib/requirePermission";
import { readStaff } from "@/lib/repo/staff/shadow-read";
import { salesRead } from "@/lib/repo/sales/shadow";
import { istToday } from "@/lib/ist";
import { salesTargetReport, targetEnd, targetStart } from "@/lib/sales-target-report";

export const dynamic = "force-dynamic";

/**
 * GET /api/sales-targets[?staff=<name>]
 * Every Sales Target this person may see (a salesman: his own; the Admin / Manager / HR: everyone's, or one person's
 * with ?staff=), each worked out fresh from the bills (lib/sales-target-report.ts): target, achieved, remaining, sale
 * by day, other products sold, incentive. Read-only; targets are still created as Sales Target tasks.
 */
export async function GET(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in." }, { status: 401 });
    const staff = new URL(req.url).searchParams.get("staff");
    // Who may see which task: the same rule as Staff Tasks (lib/repo/staff, through the read:staff switch).
    // The Cashier and Accounts see the Staff Leaderboard: from it they may look at one person's targets (read only).
    const listRole = staff && ["cashier", "accounts"].includes(actor.role) ? "manager" : actor.role;
    const tasks: any[] = (await readStaff<any[]>("tasks.list", { actor: { id: actor.id, name: actor.name, role: listRole }, staff, status: null })).filter(
      (t: any) => t.taskType === "sales_target"
    );
    if (tasks.length === 0) return NextResponse.json({ success: true, data: [] });

    const today = istToday();
    const from = tasks.map(targetStart).filter(Boolean).sort()[0];
    const to = tasks.map((t) => targetEnd(t, today)).sort().reverse()[0];
    // The bills of that whole period once (through the sales read switch), then each target picks its own.
    const bills: any[] = await salesRead<any[]>("profitLoss.invoices", { startDate: from, endDate: to });

    const data = tasks
      .map((t) => ({
        _id: String(t._id),
        taskTitle: t.taskTitle,
        assignedStaff: t.assignedStaff,
        assignedDate: t.assignedDate,
        dueDate: t.dueDate,
        status: t.status,
        description: t.description || "",
        report: salesTargetReport(t, bills, today),
      }))
      .sort((a, b) => String(b.dueDate).localeCompare(String(a.dueDate)) || String(a.assignedStaff).localeCompare(String(b.assignedStaff)));
    return NextResponse.json({ success: true, data, today });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
