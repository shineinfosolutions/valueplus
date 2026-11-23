import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import Item from "@/models/Item";
import StockAdjustment from "@/models/StockAdjustment";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { applyStockMovement } from "@/lib/stock";
import { istToday } from "@/lib/ist";

export const dynamic = "force-dynamic";

/**
 * One-time stock correction to the paper stock sheet of 22 Nov 2026 (owner, 2026-11-23: "make the system match the
 * paper", Y51 Pro left out). The gift items counted fewer than the system holds (given with sales, not billed): taken
 * out as one stock adjustment. Admin only; runs once.
 */
const TAG = "paper-stock-sheet-2026-11-22";
const LINES: { id: string; out: number }[] = [
  { id: "6abfa49526b871dd47788d3c", out: 3 }, // KRATOS KR-507 power bank: 9 → 6
  { id: "6abfa49426b871dd47788d2a", out: 4 }, // HAPIPOLA BT sports neckband: 8 → 4
  { id: "6abfa49526b871dd47788d36", out: 1 }, // HAPIPOLA Wave TWS: 8 → 7
  { id: "6abfa49426b871dd47788d30", out: 3 }, // Hapipola Rock 24 speaker: 8 → 5
];

const done = async () => !!(await StockAdjustment.findOne({ adjustmentNo: TAG }).select("_id").lean());

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
  await connectToDatabase();
  return NextResponse.json({ success: true, data: { left: !(await done()) } });
}

export async function POST() {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    await connectToDatabase();
    if (await done()) return NextResponse.json({ success: false, error: "This correction is already done." }, { status: 409 });

    const items: any[] = await Item.find({ _id: { $in: LINES.map((l) => l.id) } }).select("name currentStock stockByWarehouse").lean();
    const byId = new Map(items.map((i) => [String(i._id), i]));
    const wh = items.flatMap((i) => i.stockByWarehouse || []).find((w: any) => (Number(w.qty) || 0) > 0)?.warehouseId || null;
    const rows = LINES.filter((l) => byId.has(l.id)).map((l) => ({ ...l, item: byId.get(l.id) }));

    await StockAdjustment.create({
      adjustmentNo: TAG,
      date: istToday(),
      reason: "Stock made equal to the paper stock sheet of 22 Nov 2026 (gift items given and not billed)",
      ...(wh ? { warehouseId: wh } : {}),
      items: rows.map((r) => ({ itemId: r.id, itemName: r.item.name, quantity: r.out, type: "out", remarks: "Paper stock sheet 22 Nov 2026" })),
    });
    const changes: string[] = [];
    for (const r of rows) {
      // The warehouse that holds this product's stock (each item's own).
      const own = (r.item.stockByWarehouse || []).find((w: any) => (Number(w.qty) || 0) > 0)?.warehouseId || wh;
      await applyStockMovement(r.id, own ? String(own) : null, -r.out);
      changes.push(`${r.item.name}: −${r.out}`);
    }
    await AuditLog.create({
      action: "stock.fix.paper",
      entityType: "Item",
      entityRef: TAG,
      reason: `Stock made equal to the paper sheet of 22 Nov 2026: ${changes.join("; ")}`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { changes },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { changes } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
