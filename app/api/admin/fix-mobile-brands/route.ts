import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import Item from "@/models/Item";
import Brand from "@/models/Brand";
import InventoryAudit from "@/models/InventoryAudit";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { getWriteMode } from "@/lib/d1/write-mode";
import { mobileBrandFix } from "@/lib/mobile-brand-fix";

export const dynamic = "force-dynamic";

/**
 * One-time fix (owner, 2026-11-22): phones with the brand "MOBILE & ACCESSORIES" get the brand of their category
 * (OPPO / REALME / VIVO / SAMSUNG) and the category "Mobiles & Smart Devices" (lib/mobile-brand-fix.ts). Open audits'
 * lines follow, so today's Mobile audit groups them by brand. Admin only. GET says how many are left.
 */
async function toFix() {
  await connectToDatabase();
  const items: any[] = await Item.find({ status: { $ne: "inactive" } }).select("_id name brand category").lean();
  return items.map((it) => ({ it, fix: mobileBrandFix(it) })).filter((x) => x.fix) as { it: any; fix: { brand: string; category: string } }[];
}

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
  return NextResponse.json({ success: true, data: { left: (await toFix()).length } });
}

export async function POST() {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    if ((await getWriteMode("masters")) !== "mongo") return NextResponse.json({ success: false, error: "Master data is being moved right now; try again later." }, { status: 409 });
    const list = await toFix();
    const tally: Record<string, number> = {};
    for (const { it, fix } of list) {
      await Item.updateOne({ _id: it._id }, { $set: { brand: fix.brand, category: fix.category } });
      tally[fix.brand] = (tally[fix.brand] || 0) + 1;
    }
    // The brands exist in the brand list (OPPO / REALME / VIVO / SAMSUNG).
    for (const name of Object.keys(tally)) {
      const exists = await Brand.findOne({ name: { $regex: new RegExp(`^${name}$`, "i") } }).select("_id").lean();
      if (!exists) await Brand.create({ name, status: "active" }).catch(() => {});
    }
    // Open audits: the lines of these products take the new category (the brand is read from the product).
    const ids = new Map(list.map(({ it, fix }) => [String(it._id), fix]));
    const audits: any[] = await InventoryAudit.find({ status: "In Progress", "items.productId": { $in: [...ids.keys()] } });
    for (const a of audits) {
      for (const line of a.items as any[]) {
        const fix = ids.get(String(line.productId));
        if (fix) line.category = fix.category;
      }
      a.markModified("items");
      await a.save();
    }
    await AuditLog.create({
      action: "item.brand.fix",
      entityType: "Item",
      entityRef: "mobile brands",
      reason: `Phone brands set from their category: ${Object.entries(tally).map(([b, n]) => `${n} ${b}`).join(", ") || "nothing to change"}; category Mobiles & Smart Devices`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { changes: list.map(({ it, fix }) => ({ name: it.name, from: `${it.brand} / ${it.category}`, to: `${fix.brand} / ${fix.category}` })) },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { changed: list.length, tally } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
