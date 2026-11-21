import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import Category from "@/models/Category";
import Item from "@/models/Item";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { getWriteMode } from "@/lib/d1/write-mode";
import { acSubCategoryFor } from "@/lib/sub-category";

export const dynamic = "force-dynamic";

/**
 * One-time fill (owner, 2026-11-21): makes "Split AC" and "Window AC" sub-categories under "Air Conditioners" (when
 * missing) and sets the sub-category of the products in that category that have none: "WINDOW" in the name → Window
 * AC, the rest → Split AC. Admin only. GET tells how many products would be filled.
 */
async function plan() {
  await connectToDatabase();
  const parent: any = await Category.findOne({ name: { $regex: /^air conditioners?$/i }, $or: [{ parentId: null }, { parentId: "" }, { parentId: { $exists: false } }] }).lean();
  const items: any[] = await Item.find({ category: { $regex: /^air conditioners?$/i }, $or: [{ subCategory: { $exists: false } }, { subCategory: "" }, { subCategory: null }] })
    .select("_id name")
    .lean();
  return { parent, items };
}

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
  const { parent, items } = await plan();
  return NextResponse.json({ success: true, data: { hasParent: !!parent, toFill: items.length } });
}

export async function POST() {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    if ((await getWriteMode("masters")) !== "mongo") return NextResponse.json({ success: false, error: "Master data is being moved right now; try again later." }, { status: 409 });

    const { parent, items } = await plan();
    if (!parent) return NextResponse.json({ success: false, error: "There is no \"Air Conditioners\" category." }, { status: 404 });
    const parentId = String(parent._id);
    for (const name of ["Split AC", "Window AC"]) {
      const exists = await Category.findOne({ parentId, name: { $regex: new RegExp(`^${name}$`, "i") } }).lean();
      if (!exists) await Category.create({ name, description: "", parentId, status: "active" });
    }
    let split = 0;
    let window = 0;
    for (const it of items) {
      const sub = acSubCategoryFor(it.name);
      await Item.updateOne({ _id: it._id }, { $set: { subCategory: sub } });
      if (sub === "Window AC") window++;
      else split++;
    }
    await AuditLog.create({
      action: "item.subcategory.fill",
      entityType: "Item",
      entityRef: "Air Conditioners",
      reason: `Sub-categories filled: ${split} Split AC, ${window} Window AC`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { split, window },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { split, window } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
