import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/db";
import Item from "@/models/Item";
import AuditLog from "@/models/AuditLog";
import PurchaseEntry from "@/models/PurchaseEntry";
import { getActor } from "@/lib/requirePermission";
import { freezeMissingLineCosts } from "@/lib/sale-cost";
import { restoreCandidates } from "@/lib/price-restore";

export const dynamic = "force-dynamic";

const ADMIN = ["admin", "superadmin"];

/**
 * Admin only. Purchase costs that price-sheet uploads changed (lib/price-restore.ts).
 *   GET                       -> the list: product, current cost, original cost, each sheet change
 *   POST { itemIds: [...] }   -> puts those products' purchase cost back to the original
 * Read from MongoDB: the answer is written back.
 */
async function candidates() {
  await connectToDatabase();
  const logs: any[] = await AuditLog.find({ action: "item.price.import" }).select("action createdAt performedBy entityRef metadata").lean();
  const items: any[] = await Item.find({}).select("name purchasePrice").lean();
  const purchases: any[] = await PurchaseEntry.find({ type: { $ne: "debit-note" }, status: { $ne: "cancelled" } })
    .select("items.itemId items.name billDate createdAt")
    .lean();
  const after = (itemId: string, name: string, since: string) =>
    purchases.some((p) => {
      const when = p.createdAt ? new Date(p.createdAt).toISOString() : `${p.billDate}T23:59:59.000Z`;
      if (when <= since) return false;
      return (p.items || []).some((l: any) => String(l.itemId || "") === itemId || String(l.name || "").trim() === name);
    });
  return restoreCandidates(logs, items, after);
}

export async function GET() {
  try {
    const actor = await getActor();
    if (!actor || !ADMIN.includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    return NextResponse.json({ success: true, data: await candidates() });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const actor = await getActor();
    if (!actor || !ADMIN.includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    const body = await req.json();
    const wanted = new Set((Array.isArray(body.itemIds) ? body.itemIds : []).map(String));
    if (wanted.size === 0) return NextResponse.json({ success: false, error: "Choose the products first." }, { status: 400 });
    // Worked out again here, so only products still eligible are changed.
    const list = (await candidates()).filter((c) => wanted.has(c.itemId) && mongoose.isValidObjectId(c.itemId));
    if (list.length === 0) return NextResponse.json({ success: false, error: "Nothing to restore." }, { status: 400 });

    // Bills already made keep the cost they were sold at (the same guard the sheet upload used).
    const billsCostFrozen = await freezeMissingLineCosts();
    const write = await Item.bulkWrite(
      list.map((c) => ({ updateOne: { filter: { _id: c.itemId }, update: { $set: { purchasePrice: c.originalCost } } } }))
    );
    await AuditLog.create({
      action: "item.price.restore",
      entityType: "Item",
      entityRef: `${list.length} products`,
      reason: `Purchase cost put back to what it was before the price-sheet uploads, for ${list.length} products`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { billsCostFrozen, items: list.map((c) => ({ name: c.name, from: c.currentCost, to: c.originalCost })) },
    }).catch(() => {});
    return NextResponse.json({ success: true, restored: write.modifiedCount || 0, message: `Purchase cost restored for ${write.modifiedCount || 0} products.` });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
