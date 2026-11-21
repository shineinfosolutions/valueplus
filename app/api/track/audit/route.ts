import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/db";
import InventoryAudit from "@/models/InventoryAudit";
import { photoLinkSecret, readPhotoCode } from "@/lib/photo-link";

export const dynamic = "force-dynamic";

/**
 * A finished audit's full report behind the WhatsApp link (app/a/[code]), no sign-in: the signed code names the audit
 * ("A:<id>") and expires after 30 days. Read like the audit route (MongoDB).
 */
export async function GET(req: Request) {
  try {
    const subject = await readPhotoCode(new URL(req.url).searchParams.get("c") || "", photoLinkSecret());
    const id = subject?.startsWith("A:") ? subject.slice(2) : "";
    if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, error: "This report link is not valid or has expired." }, { status: 404 });
    await connectToDatabase();
    const a: any = await InventoryAudit.findById(id)
      .select("auditDate auditor completedBy kind status totalExpected totalPhysical totalDiscrepancy items.productName items.vpCode items.category items.expectedStock items.physicalStock items.difference items.locations items.remarks items.counted")
      .lean();
    if (!a) return NextResponse.json({ success: false, error: "Audit not found." }, { status: 404 });
    return NextResponse.json({ success: true, data: a });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
