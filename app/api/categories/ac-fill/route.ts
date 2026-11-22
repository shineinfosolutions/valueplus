import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import Category from "@/models/Category";
import Item from "@/models/Item";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { getWriteMode } from "@/lib/d1/write-mode";
import { AC_CATEGORY, COOLER_CATEGORY, acCoolerTarget } from "@/lib/ac-cooler-fix";

export const dynamic = "force-dynamic";

/**
 * One-time tidy-up of the AC and cooler categories (owner, 2026-11-21 / 22): every air conditioner goes under
 * "Air Conditioners" with Split AC or Window AC, and "Air Coolers" holds only coolers (lib/ac-cooler-fix.ts).
 * Makes the Split AC / Window AC sub-categories when missing. Admin only. GET tells how many products would change.
 */
async function changes() {
  await connectToDatabase();
  const items: any[] = await Item.find({ status: { $ne: "inactive" } }).select("_id name category subCategory").lean();
  const out: { id: string; name: string; from: string; category: string; subCategory: string }[] = [];
  for (const it of items) {
    const t = acCoolerTarget(it);
    if (!t) continue;
    if (t.category !== it.category || (t.subCategory || "") !== (it.subCategory || "")) {
      out.push({ id: String(it._id), name: it.name, from: String(it.category || ""), ...t });
    }
  }
  return out;
}

const topCategory = (name: string) =>
  Category.findOne({ name: { $regex: new RegExp(`^${name}$`, "i") }, $or: [{ parentId: null }, { parentId: "" }, { parentId: { $exists: false } }] }).lean();

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
  const list = await changes();
  return NextResponse.json({ success: true, data: { hasParent: true, toFill: list.length } });
}

export async function POST() {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    if ((await getWriteMode("masters")) !== "mongo") return NextResponse.json({ success: false, error: "Master data is being moved right now; try again later." }, { status: 409 });

    await connectToDatabase();
    let parent: any = await topCategory(AC_CATEGORY);
    if (!parent) parent = (await Category.create({ name: AC_CATEGORY, status: "active" })).toObject();
    if (!(await topCategory(COOLER_CATEGORY))) await Category.create({ name: COOLER_CATEGORY, status: "active" });
    const parentId = String(parent._id);
    for (const name of ["Split AC", "Window AC"]) {
      const exists = await Category.findOne({ parentId, name: { $regex: new RegExp(`^${name}$`, "i") } }).lean();
      if (!exists) await Category.create({ name, description: "", parentId, status: "active" });
    }

    const list = await changes();
    const tally: Record<string, number> = {};
    for (const c of list) {
      await Item.updateOne({ _id: c.id }, { $set: { category: c.category, subCategory: c.subCategory } });
      const k = c.subCategory ? c.subCategory : c.category;
      tally[k] = (tally[k] || 0) + 1;
    }
    await AuditLog.create({
      action: "item.category.fix",
      entityType: "Item",
      entityRef: "AC & coolers",
      reason: `AC / cooler categories set: ${Object.entries(tally).map(([k, n]) => `${n} ${k}`).join(", ") || "nothing to change"}`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { changes: list.map((c) => ({ name: c.name, from: c.from, to: c.subCategory ? `${c.category} > ${c.subCategory}` : c.category })) },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { changed: list.length, tally, split: tally["Split AC"] || 0, window: tally["Window AC"] || 0, coolers: tally[COOLER_CATEGORY] || 0 } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
