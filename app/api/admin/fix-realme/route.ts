import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import Item from "@/models/Item";
import SerialNumber from "@/models/SerialNumber";
import StockAdjustment from "@/models/StockAdjustment";
import InventoryAudit from "@/models/InventoryAudit";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { applyStockMovement } from "@/lib/stock";
import { scanLocations } from "@/lib/audit-scan";
import { locationTotal } from "@/lib/audit-locations";
import { istToday, istYear } from "@/lib/ist";

export const dynamic = "force-dynamic";

/**
 * One-time Realme fix (owner, 2026-11-22). A phone booked as "realme 16x 6/128 Glory White" is a "REALME 16T 6/128
 * Aurora Green" (IMEI 868085085041913): stock −1 / +1 as a stock adjustment. IMEI 860723080403294 (a 16x: 860723…)
 * was linked to the 16T in the audit: moved to the 16x. Codes saved by mistake in the audit (the Realme e-waste QR
 * link, half IMEIs "041913" / "451113") are deleted. Today's open Mobile audit lines follow. Admin only; runs once.
 */
const X16 = "6abfa49626b871dd47788d5a"; // realme 16x 5G 6GB 128GB Glory White
const T16 = "6abfa49626b871dd47788d60"; // REALME 16T 5G 6GB 128GB AURORA GREEN
const MOVED_IMEI = "860723080403294";
const BAD_CODES = ["HTTPSWWWREALMECOMINLEGALEWASTEMANAGEMENT", "041913", "451113"];
const DONE_TAG = "realme-16x-16t-fix-2026-11-22";

async function alreadyDone() {
  return !!(await StockAdjustment.findOne({ adjustmentNo: DONE_TAG }).select("_id").lean());
}

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
  await connectToDatabase();
  return NextResponse.json({ success: true, data: { left: !(await alreadyDone()) } });
}

export async function POST() {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    await connectToDatabase();
    if (await alreadyDone()) return NextResponse.json({ success: false, error: "This fix is already done." }, { status: 409 });

    const x16: any = await Item.findById(X16).select("name stockByWarehouse currentStock").lean();
    const t16: any = await Item.findById(T16).select("name").lean();
    if (!x16 || !t16) return NextResponse.json({ success: false, error: "The Realme products were not found." }, { status: 404 });
    // The warehouse holding the 16x piece (the 16T piece is counted there too).
    const wh = (x16.stockByWarehouse || []).find((w: any) => (Number(w.qty) || 0) > 0)?.warehouseId || null;
    const done: string[] = [];

    // 1. Stock: 16x −1, 16T +1 (a stock adjustment, so it shows in the product ledgers).
    await StockAdjustment.create({
      adjustmentNo: DONE_TAG,
      date: istToday(),
      reason: "Booked as realme 16x 6/128 Glory White, the phone is a REALME 16T 6/128 Aurora Green (IMEI 868085085041913)",
      ...(wh ? { warehouseId: wh } : {}),
      items: [
        { itemId: X16, itemName: x16.name, quantity: 1, type: "out", remarks: "Is a 16T (IMEI 868085085041913)" },
        { itemId: T16, itemName: t16.name, quantity: 1, type: "in", remarks: "Was booked as 16x" },
      ],
    });
    await applyStockMovement(X16, wh ? String(wh) : null, -1);
    await applyStockMovement(T16, wh ? String(wh) : null, 1);
    done.push("stock 16x −1 / 16T +1");

    // 2. IMEI 860723080403294 belongs to the 16x.
    const moved = await SerialNumber.updateOne({ serialNumber: MOVED_IMEI }, { $set: { itemId: X16, itemName: x16.name } });
    if (moved.modifiedCount) done.push(`IMEI ${MOVED_IMEI} moved to the 16x`);

    // 3. Codes saved by mistake.
    const del = await SerialNumber.deleteMany({ serialNumber: { $in: BAD_CODES } });
    if (del.deletedCount) done.push(`${del.deletedCount} wrong code(s) deleted`);

    // 4. Today's open Mobile audit: wrong scans removed, the 16x IMEI scan moved, the two lines' system stock and counts
    // worked out again.
    const audits: any[] = await InventoryAudit.find({ status: "In Progress", kind: "mobile" });
    for (const a of audits) {
      const lineX = a.items.find((i: any) => String(i.productId) === X16);
      const lineT = a.items.find((i: any) => String(i.productId) === T16);
      let movedScan: any = null;
      for (const line of a.items as any[]) {
        const before = (line.scans || []).length;
        line.scans = (line.scans || []).filter((sc: any) => {
          if (BAD_CODES.includes(sc.code)) return false;
          if (sc.code === MOVED_IMEI && String(line.productId) !== X16) {
            movedScan = sc;
            return false;
          }
          return true;
        });
        if (line.scans.length !== before || line === lineX || line === lineT) {
          if (line === lineX && movedScan) line.scans = [...(line.scans || []), movedScan];
          if (line === lineX && a.auditDate === istToday()) line.expectedStock = Math.max(0, (Number(line.expectedStock) || 0) - 1);
          if (line === lineT && a.auditDate === istToday()) line.expectedStock = (Number(line.expectedStock) || 0) + 1;
          const loc = scanLocations(line.scans, 0, a.kind);
          line.locations = loc;
          line.physicalStock = locationTotal(loc);
          line.difference = line.physicalStock - (Number(line.expectedStock) || 0);
        }
      }
      if (movedScan && lineX && !lineX.scans.some((sc: any) => sc.code === MOVED_IMEI)) {
        lineX.scans = [...(lineX.scans || []), movedScan];
        const loc = scanLocations(lineX.scans, 0, a.kind);
        lineX.locations = loc;
        lineX.physicalStock = locationTotal(loc);
        lineX.difference = lineX.physicalStock - (Number(lineX.expectedStock) || 0);
      }
      a.markModified("items");
      await a.save();
    }
    if (audits.length) done.push(`${audits.length} open Mobile audit(s) corrected`);

    await AuditLog.create({
      action: "stock.fix.realme",
      entityType: "Item",
      entityRef: "realme 16x / 16T",
      reason: `Realme fix: ${done.join(", ")}`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { done, year: istYear() },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { done } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
