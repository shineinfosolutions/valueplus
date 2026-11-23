import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import Item from "@/models/Item";
import SerialNumber from "@/models/SerialNumber";
import StockAdjustment from "@/models/StockAdjustment";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { applyStockMovement } from "@/lib/stock";
import { istToday } from "@/lib/ist";

export const dynamic = "force-dynamic";

/**
 * One-time correction (owner, 2026-11-23), after the Mobile audit of 23 Nov and the paper sheet of 22 Nov:
 *  - the 22 Nov Realme fix moved one piece from realme 16x 6/128 Glory White to REALME 16T 6/128 Aurora Green, but the
 *    shop holds 16T AG 2 and 16x GW 1 (IMEI 860723080403294): that stock move is undone;
 *  - IMEI 860723083097614 was linked to 16x 6/128 Endurance Brown in the 21 Nov audit; the shop's piece is the
 *    4/128 Endurance Brown: moved there (no stock change).
 * Admin only; runs once.
 */
const TAG = "realme-16t-16x-revert-2026-11-23";
const T16_AG = "6abfa49626b871dd47788d60"; // REALME 16T 5G 6GB 128GB AURORA GREEN
const X16_GW6 = "6abfa49626b871dd47788d5a"; // realme 16x 5G 6GB 128GB Glory White
const X16_EB4 = "6abfa49726b871dd47788d78"; // realme 16x 5G 4GB 128GB Endurance Brown
const EB_IMEI = "860723083097614";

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

    const t16: any = await Item.findById(T16_AG).select("name stockByWarehouse").lean();
    const x16: any = await Item.findById(X16_GW6).select("name").lean();
    const eb4: any = await Item.findById(X16_EB4).select("name").lean();
    if (!t16 || !x16 || !eb4) return NextResponse.json({ success: false, error: "The Realme products were not found." }, { status: 404 });
    const wh = (t16.stockByWarehouse || []).find((w: any) => (Number(w.qty) || 0) > 0)?.warehouseId || null;
    const doneList: string[] = [];

    await StockAdjustment.create({
      adjustmentNo: TAG,
      date: istToday(),
      reason: "Undo of the 22 Nov Realme stock move: the shop holds 16T 6/128 Aurora Green 2 and 16x 6/128 Glory White 1 (audit 23 Nov, paper 22 Nov)",
      ...(wh ? { warehouseId: wh } : {}),
      items: [
        { itemId: T16_AG, itemName: t16.name, quantity: 1, type: "out", remarks: "Shop holds 2" },
        { itemId: X16_GW6, itemName: x16.name, quantity: 1, type: "in", remarks: "Shop holds 1 (IMEI 860723080403294)" },
      ],
    });
    await applyStockMovement(T16_AG, wh ? String(wh) : null, -1);
    await applyStockMovement(X16_GW6, wh ? String(wh) : null, 1);
    doneList.push("16T Aurora Green −1, 16x 6/128 Glory White +1");

    const moved = await SerialNumber.updateOne({ serialNumber: EB_IMEI }, { $set: { itemId: X16_EB4, itemName: eb4.name } });
    if (moved.modifiedCount) doneList.push(`IMEI ${EB_IMEI} moved to 16x 4/128 Endurance Brown`);

    await AuditLog.create({
      action: "stock.fix.realme2",
      entityType: "Item",
      entityRef: "realme 16x / 16T",
      reason: `Realme correction: ${doneList.join("; ")}`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { done: doneList },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { done: doneList } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
