import { NextResponse } from "next/server";
import { getActor } from "@/lib/requirePermission";
import { makePhotoCode, photoLinkSecret } from "@/lib/photo-link";

export const dynamic = "force-dynamic";

/** The link to a bill's delivery photos for the WhatsApp group message (signed-in staff only; valid 30 days). */
export async function GET(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    const url = new URL(req.url);
    const invoiceNumber = String(url.searchParams.get("invoiceNumber") || "").trim();
    if (!invoiceNumber) return NextResponse.json({ success: false, error: "Choose the bill first." }, { status: 400 });
    const code = await makePhotoCode(invoiceNumber, photoLinkSecret());
    return NextResponse.json({ success: true, data: { url: `${url.origin}/p/${code}` } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
