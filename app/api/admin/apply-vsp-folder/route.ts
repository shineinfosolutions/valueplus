import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/db";
import Item from "@/models/Item";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { matchVspRows, priceUpdateSet, type VspSheetRow } from "@/lib/vsp-import";
import folder from "@/lib/data/vsp-folder-2026-11-26.json";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * One-time (owner, 2026-11-26): the 18 brand price sheets of the VSP folder (read into lib/data/vsp-folder-2026-11-26.json
 * by lib/vsp-import.ts) applied to the products at once: VSP, V+NLC and MOP, exactly as "Update Prices from Sheet"
 * would for each sheet. Never the purchase price. Admin only.
 *  GET   { left, files, rows } — `left` until it has been applied once.
 *  POST  apply; returns how many products changed.
 */
const ACTION = "item.price.folder";
const FROM = "VSP folder (26 Nov 2026)";
const rows = (folder as any).rows as (VspSheetRow & { file: string })[];

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
  await connectToDatabase();
  const done = await AuditLog.exists({ action: ACTION });
  return NextResponse.json({ success: true, data: { left: !done, files: (folder as any).files.length, rows: rows.length } });
}

export async function POST() {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    await connectToDatabase();
    const items = await Item.find({}, { name: 1, code: 1, vpCode: 1, supplierCodes: 1, brand: 1, vsp: 1, vNlc: 1, mop: 1, purchasePrice: 1, sellingPrice: 1 }).lean();
    const result = matchVspRows(rows, items);
    const ops = result.updates
      .filter((u) => mongoose.isValidObjectId(u.itemId))
      .map((u) => ({ updateOne: { filter: { _id: u.itemId }, update: { $set: priceUpdateSet(u, actor.name, FROM) } } }))
      .filter((op) => Object.keys(op.updateOne.update.$set).length > 0);
    const write = ops.length ? await Item.bulkWrite(ops) : null;
    const applied = write?.modifiedCount || 0;
    await AuditLog.create({
      action: ACTION,
      entityType: "Item",
      entityRef: FROM,
      reason: `Prices (VSP / V+NLC / MOP) from the VSP folder (${(folder as any).files.length} sheets) for ${applied} products`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: {
        files: (folder as any).files,
        updates: result.updates.map((u) => ({ name: u.name, model: u.model, sheet: u.sheet, oldVsp: u.oldVsp, newVsp: u.newVsp, oldVnlc: u.oldVnlc, newVnlc: u.newVnlc, oldMop: u.oldMop, newMop: u.newMop })),
      },
    }).catch(() => {});
    return NextResponse.json({
      success: true,
      data: { applied, matched: result.updates.length + result.unchanged.length, unchanged: result.unchanged.length, notInList: result.notAdded.length },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
