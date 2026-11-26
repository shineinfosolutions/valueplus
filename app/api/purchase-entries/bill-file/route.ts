import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import connectToDatabase from "@/lib/db";
import PurchaseEntry from "@/models/PurchaseEntry";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";

export const dynamic = "force-dynamic";

/**
 * The supplier's bill PDF kept with a purchase entry (owner, 2026-11-26), so the Admin can open it any time.
 *  POST multipart { id, file }  saves the PDF on the entry (R2 "purchase-bills/…"). Whoever makes purchase entries may
 *                               attach one to an entry that has none (sent right after the entry is saved); only the
 *                               Admin may replace a saved one.
 *  GET  ?id=<entry id>          the PDF itself — Admin only.
 */
const ATTACH_ROLES = ["admin", "superadmin", "manager", "warehouse"];
const ADMIN = ["admin", "superadmin"];
const MAX_BYTES = 10 * 1024 * 1024;
const bucket = (): any => (getCloudflareContext().env as any).DELIVERY_PROOFS;

export async function POST(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!ATTACH_ROLES.includes(actor.role)) return NextResponse.json({ success: false, error: "Your role cannot attach a purchase bill." }, { status: 403 });
    const form = await req.formData();
    const id = String(form.get("id") || "");
    const file = form.get("file");
    if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, error: "Purchase entry not found." }, { status: 404 });
    if (!(file instanceof File)) return NextResponse.json({ success: false, error: "Choose the bill PDF." }, { status: 400 });
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf) return NextResponse.json({ success: false, error: "The bill must be a PDF file." }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ success: false, error: "The PDF is too big (10 MB at most)." }, { status: 400 });

    await connectToDatabase();
    const entry: any = await PurchaseEntry.findById(id).select("billNo supplierName billFile").lean();
    if (!entry) return NextResponse.json({ success: false, error: "Purchase entry not found." }, { status: 404 });
    if (entry.billFile?.key && !ADMIN.includes(actor.role)) {
      return NextResponse.json({ success: false, error: "This entry already has its bill PDF. Only the Admin can replace it." }, { status: 409 });
    }
    const r2 = bucket();
    if (!r2) return NextResponse.json({ success: false, error: "File storage is not set up." }, { status: 500 });
    const safe = String(entry.billNo || id).replace(/[^A-Za-z0-9_-]/g, "_");
    const key = `purchase-bills/${safe}-${id}-${Date.now()}.pdf`;
    await r2.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: "application/pdf" },
      customMetadata: { purchaseEntryId: id, billNo: String(entry.billNo || ""), uploadedBy: actor.name },
    });
    const billFile = { key, name: file.name, size: file.size, type: "application/pdf", uploadedBy: actor.name, uploadedAt: new Date() };
    await PurchaseEntry.updateOne({ _id: id }, { $set: { billFile } });
    await AuditLog.create({
      action: entry.billFile?.key ? "purchase.bill.replace" : "purchase.bill.attach",
      entityType: "PurchaseEntry",
      entityRef: String(entry.billNo || ""),
      entityId: id,
      partyName: entry.supplierName || "",
      reason: `Bill PDF "${file.name}" saved with purchase ${entry.billNo}`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { key, previousKey: entry.billFile?.key || "" },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { name: file.name, uploadedBy: actor.name } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!ADMIN.includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can open purchase bills." }, { status: 403 });
    const id = new URL(req.url).searchParams.get("id") || "";
    if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, error: "Purchase entry not found." }, { status: 404 });
    await connectToDatabase();
    const entry: any = await PurchaseEntry.findById(id).select("billNo billFile").lean();
    if (!entry?.billFile?.key) return NextResponse.json({ success: false, error: "No bill PDF is saved for this entry." }, { status: 404 });
    const obj = await bucket().get(entry.billFile.key);
    if (!obj) return NextResponse.json({ success: false, error: "The PDF file was not found." }, { status: 404 });
    const name = String(entry.billFile.name || `${entry.billNo}.pdf`).replace(/[^A-Za-z0-9._ -]/g, "_");
    return new Response(obj.body, {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "private, max-age=300" },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
