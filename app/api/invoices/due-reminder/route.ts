import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import Invoice from "@/models/Invoice";
import { getActor } from "@/lib/requirePermission";

export const dynamic = "force-dynamic";

/**
 * Records that a WhatsApp payment reminder was sent from the dashboard's dues list (owner, 2026-11-21), so the row
 * shows "Reminded today". POST { invoiceNumber }. The message itself is sent by the person from WhatsApp.
 */
export async function POST(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const invoiceNumber = String(body.invoiceNumber || "").trim();
    if (!invoiceNumber) return NextResponse.json({ success: false, error: "Choose the bill first." }, { status: 400 });
    await connectToDatabase();
    const at = new Date();
    const res = await Invoice.updateOne({ invoiceNumber }, { $set: { dueReminderAt: at, dueReminderBy: actor.name } });
    if (!res.matchedCount) return NextResponse.json({ success: false, error: "Bill not found." }, { status: 404 });
    return NextResponse.json({ success: true, data: { invoiceNumber, dueReminderAt: at, dueReminderBy: actor.name } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
