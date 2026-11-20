import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import connectToDatabase from "@/lib/db";
import Invoice from "@/models/Invoice";
import { photoKeysOf, photoLinkSecret, readPhotoCode } from "@/lib/photo-link";

export const dynamic = "force-dynamic";

/**
 * The delivery photos behind a WhatsApp link (app/p/[code]), no sign-in: the signed code names the bill and expires
 * after 30 days. GET ?c=code → the bill number, products and photo count; GET ?c=code&n=2 → that photo.
 * Read like the store-exit photo route (MongoDB, the photo keys on the bill).
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const invoiceNumber = await readPhotoCode(url.searchParams.get("c") || "", photoLinkSecret());
    if (!invoiceNumber) return NextResponse.json({ success: false, error: "This photo link is not valid or has expired." }, { status: 404 });

    await connectToDatabase();
    const invoice: any = await Invoice.findOne({ invoiceNumber })
      .select("invoiceNumber date customerName items.itemName items.quantity storeExit.lines.lineIndex storeExit.lines.photoKeys deliveryProofKey deliveryProofKeys deliveredAt")
      .lean();
    if (!invoice) return NextResponse.json({ success: false, error: "Bill not found." }, { status: 404 });
    const keys = photoKeysOf(invoice);

    const nParam = url.searchParams.get("n");
    if (nParam !== null) {
      const key = keys[Math.max(0, Number(nParam) || 0)];
      if (!key) return NextResponse.json({ success: false, error: "No such photo." }, { status: 404 });
      const obj = await (getCloudflareContext().env as any).DELIVERY_PROOFS.get(key);
      if (!obj) return NextResponse.json({ success: false, error: "The photo file was not found." }, { status: 404 });
      return new Response(obj.body, {
        headers: { "Content-Type": obj.httpMetadata?.contentType || "image/jpeg", "Cache-Control": "private, max-age=3600" },
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        invoiceNumber: invoice.invoiceNumber,
        customerName: String(invoice.customerName || "").trim(),
        deliveredAt: invoice.deliveredAt || null,
        products: (invoice.items || []).map((it: any) => (Number(it.quantity) > 1 ? `${it.itemName} x${it.quantity}` : String(it.itemName || ""))),
        count: keys.length,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
