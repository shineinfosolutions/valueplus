import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/db";
import Item from "@/models/Item";
import PurchaseEntry from "@/models/PurchaseEntry";
import StockTransfer from "@/models/StockTransfer";
import SerialNumber from "@/models/SerialNumber";
import InventoryAudit from "@/models/InventoryAudit";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";

export const dynamic = "force-dynamic";

/**
 * One-time delete (owner, 2026-11-21) of the test product "Ai+ Mobile (4/64) GB 4G" (ITM-93944422) and its records:
 * the product, purchase BILL-2026-0004 (supplier "test", only this product), serial "1234", stock transfer
 * STR-2026-3123-663 (only this product) and its lines in the stock audits. Vishal Jaiswal's estimate
 * EST-2026-0001-7923 is kept as it is (owner's choice). Admin only. GET says what is still there.
 */
const ITEM_ID = "6acc9b17c41ebab736634fa8";
const ITEM_CODE = "ITM-93944422";
const PURCHASE_ID = "6acc9b1fc41ebab736634fd9";
const TRANSFER_ID = "6aec56fff313e615ac0bc490";

async function found() {
  await connectToDatabase();
  const item: any = await Item.findOne({ _id: ITEM_ID, code: ITEM_CODE }).select("name").lean();
  const purchase: any = await PurchaseEntry.findById(PURCHASE_ID).select("billNo items.itemId").lean();
  const transfer: any = await StockTransfer.findById(TRANSFER_ID).select("transferNo items.itemId").lean();
  const serial = await SerialNumber.countDocuments({ itemId: ITEM_ID });
  const audits = await InventoryAudit.countDocuments({ "items.productId": ITEM_ID });
  return { item, purchase, transfer, serial, audits };
}

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
  const f = await found();
  const left = !!f.item || !!f.purchase || !!f.transfer || f.serial > 0 || f.audits > 0;
  return NextResponse.json({ success: true, data: { left } });
}

export async function POST() {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    const f = await found();
    // Safety: the purchase and the transfer are deleted only when this product is their only line.
    const only = (doc: any) => !!doc && (doc.items || []).length > 0 && (doc.items || []).every((it: any) => String(it.itemId) === ITEM_ID);
    if (f.purchase && !only(f.purchase)) return NextResponse.json({ success: false, error: `Purchase ${f.purchase.billNo} has other products; nothing was deleted.` }, { status: 409 });
    if (f.transfer && !only(f.transfer)) return NextResponse.json({ success: false, error: `Transfer ${f.transfer.transferNo} has other products; nothing was deleted.` }, { status: 409 });
    const done: string[] = [];
    if (f.purchase) {
      await PurchaseEntry.deleteOne({ _id: PURCHASE_ID });
      done.push(`purchase ${f.purchase.billNo}`);
    }
    if (f.transfer) {
      await StockTransfer.deleteOne({ _id: TRANSFER_ID });
      done.push(`stock transfer ${f.transfer.transferNo}`);
    }
    const ser = await SerialNumber.deleteMany({ itemId: ITEM_ID });
    if (ser.deletedCount) done.push(`${ser.deletedCount} serial number(s)`);
    // Audit lines: removed, and each audit's totals worked out again without them.
    const audits: any[] = await InventoryAudit.find({ "items.productId": ITEM_ID });
    for (const a of audits) {
      a.items = a.items.filter((i: any) => String(i.productId) !== ITEM_ID);
      if (a.status !== "In Progress") {
        a.totalExpected = a.items.reduce((s: number, i: any) => s + (Number(i.expectedStock) || 0), 0);
        a.totalPhysical = a.items.reduce((s: number, i: any) => s + (Number(i.physicalStock) || 0), 0);
        a.totalDiscrepancy = a.totalPhysical - a.totalExpected;
      }
      await a.save();
    }
    if (audits.length) done.push(`its line in ${audits.length} audit(s)`);
    if (f.item) {
      await Item.deleteOne({ _id: new mongoose.Types.ObjectId(ITEM_ID), code: ITEM_CODE });
      done.push(`product ${f.item.name}`);
    }
    await AuditLog.create({
      action: "item.delete.full",
      entityType: "Item",
      entityRef: ITEM_CODE,
      entityId: ITEM_ID,
      reason: `Test product Ai+ Mobile deleted with its records: ${done.join(", ") || "nothing left"} (estimate EST-2026-0001-7923 kept)`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { done },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { done } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
