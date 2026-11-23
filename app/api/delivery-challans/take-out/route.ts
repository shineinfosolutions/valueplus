import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import connectToDatabase from "@/lib/db";
import DeliveryChallan from "@/models/DeliveryChallan";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { checkSerialOnBill, serialsOnBill } from "@/lib/delivery-serial";

export const dynamic = "force-dynamic";

/**
 * Taking a delivery challan's goods out of the store (owner, 2026-11-23), like a bill's take-out: every piece's
 * serial / IMEI / QR scanned (matched to the challan's serials when it has them), front / back / side photos, a group
 * photo, the driver; then the challan is In transit. A challan made from a bill is taken out through its bill.
 *  GET ?serial=<code>  the challans not yet taken out that carry this serial (the Scan button).
 *  GET ?challanNo=<no> one challan for the take-out screen.
 *  POST multipart: challanNo, serial (one per piece), scan (one photo per piece, same order), photo x3 (front, back,
 *  side), group (1), driverName, driverPhone, vehicleNo.
 */
const ROLES = ["cashier", "manager", "admin", "superadmin", "warehouse"];
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_BYTES = 8 * 1024 * 1024;
const bucket = (): any => (getCloudflareContext().env as any).DELIVERY_PROOFS;

const OPEN = { status: "dispatched", autoFromBill: { $ne: true }, "storeExit.completedAt": { $exists: false } };

/** How many pieces must be scanned: the serials written on the challan, else its quantity. */
const piecesOf = (c: any) => Math.max(1, serialsOnBill([{ serialNumber: c.serialImei }]).length || Number(c.quantity) || 1);

function rowOf(c: any) {
  return {
    challanNo: c.challanNo,
    date: c.date,
    type: c.type,
    flowType: c.flowType || "",
    destinationParty: c.destinationParty || "",
    destinationAddress: c.destinationAddress || "",
    customerPhone: c.customerPhone || "",
    itemName: c.itemName || "",
    serialImei: c.serialImei || "",
    quantity: Number(c.quantity) || 1,
    pieces: piecesOf(c),
    driverName: c.driverName || "",
    driverPhone: c.driverPhone || "",
    vehicleNo: c.vehicleNo || "",
  };
}

export async function GET(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!ROLES.includes(actor.role)) return NextResponse.json({ success: true, data: [] });
    await connectToDatabase();
    const url = new URL(req.url);
    const challanNo = url.searchParams.get("challanNo");
    if (challanNo) {
      const c: any = await DeliveryChallan.findOne({ challanNo }).lean();
      if (!c) return NextResponse.json({ success: false, error: "Challan not found." }, { status: 404 });
      return NextResponse.json({ success: true, data: rowOf(c) });
    }
    const serial = String(url.searchParams.get("serial") || "").trim();
    if (!serial) return NextResponse.json({ success: false, error: "Scan a serial number." }, { status: 400 });
    const open: any[] = await DeliveryChallan.find({ ...OPEN, serialImei: { $regex: /\S/ } }).sort({ date: -1 }).limit(500).lean();
    const hits = open.filter((c) => checkSerialOnBill(serial, [{ serialNumber: c.serialImei }]).matched);
    return NextResponse.json({ success: true, data: hits.map(rowOf) });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!ROLES.includes(actor.role)) return NextResponse.json({ success: false, error: "Your role cannot take goods out of the store." }, { status: 403 });
    const form = await req.formData();
    const challanNo = String(form.get("challanNo") || "").trim();
    const serials = form.getAll("serial").map((v) => String(v || "").trim()).filter(Boolean);
    const scans = form.getAll("scan").filter((f): f is File => f instanceof File);
    const photos = form.getAll("photo").filter((f): f is File => f instanceof File);
    const group = form.get("group");
    const driverName = String(form.get("driverName") || "").trim();
    const driverPhone = String(form.get("driverPhone") || "").replace(/\D/g, "").slice(-10);
    const vehicleNo = String(form.get("vehicleNo") || "").trim().toUpperCase();

    await connectToDatabase();
    const c: any = await DeliveryChallan.findOne({ challanNo });
    if (!c) return NextResponse.json({ success: false, error: "Challan not found." }, { status: 404 });
    if (c.autoFromBill) return NextResponse.json({ success: false, error: `This challan was made from bill ${c.invoiceNumber}: take it out from the bill (Out for Delivery).` }, { status: 400 });
    if (c.storeExit?.completedAt || c.status !== "dispatched") return NextResponse.json({ success: false, error: "This challan is already taken out." }, { status: 409 });

    const need = piecesOf(c);
    if (serials.length < need || scans.length < serials.length) return NextResponse.json({ success: false, error: `Scan every piece (${need}).` }, { status: 400 });
    if (new Set(serials.map((s) => s.toUpperCase())).size !== serials.length) return NextResponse.json({ success: false, error: "The same piece was scanned twice." }, { status: 400 });
    const hasSerials = serialsOnBill([{ serialNumber: c.serialImei }]).length > 0;
    for (const s of serials) {
      if (hasSerials && !checkSerialOnBill(s, [{ serialNumber: c.serialImei }]).matched) {
        return NextResponse.json({ success: false, error: `The scanned serial (${s}) is not on challan ${challanNo}.` }, { status: 400 });
      }
    }
    if (photos.length < 3) return NextResponse.json({ success: false, error: "Take the front, back and side photos." }, { status: 400 });
    if (!(group instanceof File)) return NextResponse.json({ success: false, error: "Take the group photo." }, { status: 400 });
    if (!driverName) return NextResponse.json({ success: false, error: "Enter the driver's name." }, { status: 400 });
    if (driverPhone.length !== 10) return NextResponse.json({ success: false, error: "Enter a valid 10-digit driver mobile number." }, { status: 400 });
    for (const f of [...scans, ...photos, group]) {
      if (!TYPES[f.type]) return NextResponse.json({ success: false, error: "Every photo must be a JPG, PNG or WebP image." }, { status: 400 });
      if (f.size > MAX_BYTES) return NextResponse.json({ success: false, error: "A photo is too big (8 MB at most)." }, { status: 400 });
    }

    const r2 = bucket();
    if (!r2) return NextResponse.json({ success: false, error: "Photo storage is not set up." }, { status: 500 });
    const stamp = Date.now();
    const safe = challanNo.replace(/[^A-Za-z0-9_-]/g, "_");
    const put = async (f: File, label: string) => {
      const key = `challan-exit/${safe}-${stamp}-${label}.${TYPES[f.type]}`;
      await r2.put(key, await f.arrayBuffer(), { httpMetadata: { contentType: f.type }, customMetadata: { challanNo, uploadedBy: actor.name } });
      return key;
    };
    const scanKeys: string[] = [];
    for (let i = 0; i < scans.length; i++) scanKeys.push(await put(scans[i], `scan-${i + 1}`));
    const photoKeys: string[] = [];
    for (let i = 0; i < photos.length; i++) photoKeys.push(await put(photos[i], ["front", "back", "side"][i] || `photo-${i + 1}`));
    const groupKey = await put(group, "group");

    const now = new Date();
    c.storeExit = { completedAt: now, completedBy: actor.name, serials, scanKeys, photoKeys, groupKey };
    c.driverName = driverName;
    c.driverPhone = driverPhone;
    if (vehicleNo) c.vehicleNo = vehicleNo;
    c.status = "in-transit";
    c.markModified("storeExit");
    await c.save();

    await AuditLog.create({
      action: "challan.store.exit",
      entityType: "DeliveryChallan",
      entityRef: challanNo,
      entityId: String(c._id),
      partyName: c.destinationParty || "",
      reason: `Challan ${challanNo} taken out of the store (${serials.join(", ")}), driver ${driverName}`,
      performedBy: actor.name,
      performedByUserId: actor.id,
      performedByRole: actor.role,
      pinVerified: false,
      metadata: { serials, driverName, driverPhone, vehicleNo },
    }).catch(() => {});
    return NextResponse.json({ success: true, data: { challanNo, status: "in-transit" } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
