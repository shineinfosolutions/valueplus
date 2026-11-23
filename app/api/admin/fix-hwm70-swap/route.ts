import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/db";
import Invoice from "@/models/Invoice";
import SerialNumber from "@/models/SerialNumber";
import DeliveryChallan from "@/models/DeliveryChallan";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";

export const dynamic = "force-dynamic";

/**
 * One-time swap (owner, 2026-11-23) of the Haier HWM70-306 serial numbers between two bills: SVAK2026RI00100
 * (Sanjay Singh, 6 Nov) gets CB0MUV01K01PLS37AC5V and SVAK2026RI00187 (Vinod Nishad, 23 Nov) gets
 * CB0MUV01K01PLSA7ZXMW, on the bill lines, the serial-number records and the delivery challan. Admin only; once.
 */
const A = { bill: "SVAK2026RI00100", serial: "CB0MUV01K01PLSA7ZXMW" };
const B = { bill: "SVAK2026RI00187", serial: "CB0MUV01K01PLS37AC5V" };
const isHwm = (name: any) => /HWM70-306/i.test(String(name || ""));

async function state() {
  await connectToDatabase();
  const a: any = await Invoice.findOne({ invoiceNumber: A.bill }).select("items customerName customerPhone _id").lean();
  const b: any = await Invoice.findOne({ invoiceNumber: B.bill }).select("items customerName customerPhone _id").lean();
  const lineA = (a?.items || []).find((it: any) => isHwm(it.itemName));
  const lineB = (b?.items || []).find((it: any) => isHwm(it.itemName));
  return { a, b, lineA, lineB, swapped: lineA?.serialNumber === B.serial && lineB?.serialNumber === A.serial };
}

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
  const s = await state();
  return NextResponse.json({ success: true, data: { left: !!(s.lineA && s.lineB && !s.swapped) } });
}

export async function POST() {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can do this." }, { status: 403 });
    const s = await state();
    if (!s.lineA || !s.lineB) return NextResponse.json({ success: false, error: "The HWM70-306 line was not found on both bills." }, { status: 404 });
    if (s.swapped) return NextResponse.json({ success: false, error: "The serial numbers are already swapped." }, { status: 409 });
    if (s.lineA.serialNumber !== A.serial || s.lineB.serialNumber !== B.serial) {
      return NextResponse.json({ success: false, error: "The bills' serial numbers have changed since; nothing was swapped." }, { status: 409 });
    }
    const swapText = (v: any, from: string, to: string) => String(v || "").split(from).join(to);
    // 1. The bill lines (and their "Serial: ..." description).
    await Invoice.updateOne(
      { _id: s.a._id, "items._id": s.lineA._id },
      { $set: { "items.$.serialNumber": B.serial, "items.$.description": swapText(s.lineA.description, A.serial, B.serial) } }
    );
    await Invoice.updateOne(
      { _id: s.b._id, "items._id": s.lineB._id },
      { $set: { "items.$.serialNumber": A.serial, "items.$.description": swapText(s.lineB.description, B.serial, A.serial) } }
    );
    // 2. The serial-number records: which bill / customer each was sold to.
    const note = (bill: string) => ({ action: "SERIAL_SWAP", date: new Date(), performedBy: actor.name, details: `Swapped onto bill ${bill} (owner, 23 Nov 2026)` });
    await SerialNumber.updateOne(
      { serialNumber: A.serial },
      { $set: { invoiceNumber: B.bill, invoiceId: String(s.b._id), customerName: s.b.customerName, customerPhone: s.b.customerPhone }, $push: { history: note(B.bill) } }
    );
    await SerialNumber.updateOne(
      { serialNumber: B.serial },
      { $set: { invoiceNumber: A.bill, invoiceId: String(s.a._id), customerName: s.a.customerName, customerPhone: s.a.customerPhone }, $push: { history: note(A.bill) } }
    );
    // 3. Delivery challans of the two bills.
    for (const [bill, from, to] of [[A.bill, A.serial, B.serial], [B.bill, B.serial, A.serial]] as const) {
      const ch: any[] = await DeliveryChallan.find({ invoiceNumber: bill, serialImei: { $regex: from } }).select("_id serialImei").lean();
      for (const c of ch) await DeliveryChallan.updateOne({ _id: c._id }, { $set: { serialImei: swapText(c.serialImei, from, to) } });
    }
    await AuditLog.create({
      action: "serial.swap",
      entityType: "Invoice",
      entityRef: `${A.bill} / ${B.bill}`,
      reason: `HWM70-306 serial numbers swapped: ${A.bill} ${A.serial} → ${B.serial}; ${B.bill} ${B.serial} → ${A.serial}`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { a: A, b: B },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { done: `${A.bill} → ${B.serial}; ${B.bill} → ${A.serial}` } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
