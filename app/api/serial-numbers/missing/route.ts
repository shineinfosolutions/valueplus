import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/db";
import Item from "@/models/Item";
import SerialNumber from "@/models/SerialNumber";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { isMobileProduct } from "@/lib/mobile-product";
import { cleanNewSerials, missingRows } from "@/lib/missing-serials";

export const dynamic = "force-dynamic";

/**
 * Missing serial numbers (owner, 2026-11-25): the products in stock with fewer saved serial / IMEI numbers than
 * pieces, and adding the missing ones. Read from MongoDB (the source of truth): the list decides which serial numbers
 * are written, like the available-serials read (README §5: reads that decide a write stay on MongoDB).
 *  GET                                  the list.
 *  POST { itemId, serials: string[] }   save them under the product (a phone takes only valid IMEIs).
 */
const ROLES = ["admin", "superadmin", "manager", "warehouse", "cashier"];

async function savedCounts(ids?: string[]): Promise<Map<string, number>> {
  const match: any = { status: "AVAILABLE" };
  if (ids) match.itemId = { $in: ids };
  const rows: any[] = await SerialNumber.aggregate([{ $match: match }, { $group: { _id: "$itemId", n: { $sum: 1 } } }]);
  return new Map(rows.map((r) => [String(r._id), Number(r.n) || 0]));
}

export async function GET() {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!ROLES.includes(actor.role)) return NextResponse.json({ success: false, error: "Your role cannot see this list." }, { status: 403 });
    await connectToDatabase();
    const items: any[] = await Item.find({ status: { $ne: "inactive" }, currentStock: { $gt: 0 } })
      .select("name vpCode code category brand hsnCode currentStock")
      .lean();
    const rows = missingRows(
      items.map((it) => ({ ...it, mobile: isMobileProduct(it) })),
      await savedCounts()
    );
    return NextResponse.json({ success: true, data: rows });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!ROLES.includes(actor.role)) return NextResponse.json({ success: false, error: "Your role cannot add serial numbers." }, { status: 403 });
    const body = await req.json().catch(() => ({}));
    const itemId = String(body.itemId || "");
    if (!mongoose.isValidObjectId(itemId)) return NextResponse.json({ success: false, error: "Choose a product." }, { status: 400 });
    await connectToDatabase();
    const item: any = await Item.findById(itemId).select("name vpCode code category brand hsnCode currentStock").lean();
    if (!item) return NextResponse.json({ success: false, error: "Product not found." }, { status: 404 });
    const mobile = isMobileProduct(item);
    const { good, refused } = cleanNewSerials(Array.isArray(body.serials) ? body.serials : [], mobile);
    if (!good.length) {
      return NextResponse.json({ success: false, error: refused[0] || (mobile ? "Scan or type the IMEI." : "Scan or type the serial number.") }, { status: 400 });
    }
    const stock = Math.max(0, Math.floor(Number(item.currentStock) || 0));
    const saved = (await savedCounts([itemId])).get(itemId) || 0;
    const room = Math.max(0, stock - saved);
    if (good.length > room) {
      return NextResponse.json({ success: false, error: `"${item.name}" has stock ${stock} and ${saved} serial number(s) saved: only ${room} more can be added.` }, { status: 400 });
    }
    // A serial number already saved (on any product) is not saved again.
    const existing: any[] = await SerialNumber.find({ serialNumber: { $in: good } }).select("serialNumber itemName status").lean();
    for (const e of existing) refused.push(`${e.serialNumber}: already saved under ${e.itemName}${e.status === "SOLD" ? " (sold)" : ""}`);
    const taken = new Set(existing.map((e) => e.serialNumber));
    const fresh = good.filter((g) => !taken.has(g));
    const now = new Date();
    if (fresh.length) {
      await SerialNumber.insertMany(
        fresh.map((sn) => ({
          serialNumber: sn,
          itemId,
          vpCode: item.vpCode || item.code || "-",
          itemName: item.name,
          status: "AVAILABLE",
          history: [{ action: "ADDED_MISSING", date: now, performedBy: actor.name, details: "Added from Missing serial numbers" }],
        }))
      );
      await AuditLog.create({
        action: "serial.add.missing",
        entityType: "Item",
        entityRef: item.vpCode || item.code || itemId,
        entityId: itemId,
        reason: `${fresh.length} serial number(s) added to ${item.name}: ${fresh.join(", ")}`,
        performedBy: actor.name,
        performedByUserId: actor.id,
        performedByRole: actor.role,
        pinVerified: false,
        metadata: { serials: fresh },
      }).catch(() => {});
    }
    return NextResponse.json({ success: true, data: { added: fresh, refused } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
