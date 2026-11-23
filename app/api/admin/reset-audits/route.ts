import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import InventoryAudit from "@/models/InventoryAudit";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";

export const dynamic = "force-dynamic";

/**
 * Deletes the whole stock audit history (owner, 2026-11-23: "all audit history"): every Mobile, Electronic and older
 * full audit, so audits start again from today. The serial numbers / IMEIs saved while auditing are kept. Admin only;
 * the button asks to type DELETE first. GET says how many audits there are.
 */
export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
  if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: true, data: { count: 0 } });
  await connectToDatabase();
  return NextResponse.json({ success: true, data: { count: await InventoryAudit.countDocuments({}) } });
}

export async function POST(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    const body = await req.json().catch(() => ({}));
    if (String(body.confirm || "").trim().toUpperCase() !== "DELETE") return NextResponse.json({ success: false, error: "Type DELETE to confirm." }, { status: 400 });
    await connectToDatabase();
    const kinds = await InventoryAudit.aggregate([{ $group: { _id: "$kind", n: { $sum: 1 }, from: { $min: "$auditDate" }, to: { $max: "$auditDate" } } }]);
    const res = await InventoryAudit.deleteMany({});
    await AuditLog.create({
      action: "inventory.audit.reset",
      entityType: "InventoryAudit",
      entityRef: "all",
      reason: `All stock audit history deleted: ${res.deletedCount} audit(s)`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { deleted: res.deletedCount, kinds },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { deleted: res.deletedCount } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
