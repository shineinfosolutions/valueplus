import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import connectToDatabase from "@/lib/db";
import Invoice from "@/models/Invoice";
import DeliveryChallan from "@/models/DeliveryChallan";
import AuditLog from "@/models/AuditLog";
import { getActor } from "@/lib/requirePermission";
import { checkSerialOnBill } from "@/lib/delivery-serial";
import { billedDelivery, deliveryChargeRecord } from "@/lib/delivery-charge";
import { deliveryAddressOf, deliveryAddressRecord } from "@/lib/delivery-address";
import { markOutForDelivery } from "@/lib/delivery-dispatch";
import { normPerson } from "@/lib/lead-share";
import { customerDue, dueBlocked } from "@/lib/store-exit-due";
import { notifyAdmins } from "@/lib/notify";

export const dynamic = "force-dynamic";

/**
 * The product check when goods leave the store. For each product on the bill: the serial-number barcode is scanned (its
 * photo is the first photo, and the serial must be one sold on that line) and 3 photos are taken (front, back, side).
 * Then the bill is finished one of two ways: the customer takes it himself (name + phone, the bill becomes Delivered),
 * or it goes for delivery (driver + vehicle: same OTP and message as the Order Dispatch screen, status Out For Delivery).
 *
 * A third way is the immediate handover: a bill billed as "Immediate Handover" waits as `pending_handover`; the products
 * are scanned and photographed here and handed over (mode "handover", no name / phone / OTP needed). The customer may
 * take only some of them now: the checked products are handed over (`handedOverAt` / `handedOverBy` on their line) and
 * the bill stays on the handover list until the rest are handed over too; then it becomes Delivered. Any salesman may
 * work on an Immediate Handover bill, not only the one who made it (owner, 2026-11-17).
 *
 *   GET  ?list=todo|handover|done[&q=][&days=]   bills to take out / to hand over / already done (a salesman sees only
 *                                                his own, except on the handover list, where he sees every bill)
 *   GET  ?serial=                       the open bills that carry this scanned serial (the Scan quick action)
 *   GET  ?invoiceNumber=&line=&n=       one photo (Admin / Manager)
 *   POST multipart (invoiceNumber, lineIndex, serial, file x4)   saves one product's check
 *   POST json { action: "finish", invoiceNumber, mode: "self" | "delivery" | "handover", ... }
 */
const ROLES = ["salesman", "sales", "cashier", "manager", "admin", "superadmin", "warehouse"];
const VIEW_ROLES = ["admin", "superadmin", "manager"];
/** A salesman can only work on bills made under his name. */
const OWN_BILLS_ONLY = ["salesman", "sales"];
/** Salesmen take the photos with the camera; they cannot pick them from the gallery. */
const CAMERA_ONLY_ROLES = ["salesman", "sales"];
const PHOTOS_PER_PRODUCT = 4; // the serial barcode scan + front + back + side
const MAX_BYTES = 8 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function bucket(): any {
  return (getCloudflareContext().env as any).DELIVERY_PROOFS;
}

/** The bill's physical product lines (index in the bill's items, so the same line is found again). */
function productLines(invoice: any): { lineIndex: number; line: any }[] {
  return (invoice.items || [])
    .map((line: any, lineIndex: number) => ({ lineIndex, line }))
    .filter(({ line }: any) => String(line?.itemName || "").trim() && (Number(line?.quantity) || 0) > 0);
}

/** An Immediate Handover bill: any salesman may scan and hand it over. */
const isHandoverBill = (invoice: any) => invoice?.deliveryStatus === "pending_handover";

/** May this person work on this bill? A salesman: his own bills, and every Immediate Handover bill. */
function mayWorkOn(invoice: any, actor: { name: string; role: string }): boolean {
  return !OWN_BILLS_ONLY.includes(actor.role) || isHandoverBill(invoice) || isMine(invoice, actor.name);
}

function isMine(invoice: any, name: string): boolean {
  const k = normPerson(name);
  if (normPerson(invoice.salesExecutive) === k) return true;
  return (invoice.items || []).some((l: any) => l?.salesExecutive && normPerson(l.salesExecutive) === k);
}

const todayIST = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
const daysAgoIST = (n: number) => new Date(Date.now() + 330 * 60 * 1000 - n * 86400000).toISOString().slice(0, 10);

/** What the screens may see of a bill's store check: no storage keys. */
function metaOf(invoice: any) {
  const se = invoice.storeExit;
  if (!se) return null;
  return {
    mode: se.mode || "",
    takenByName: se.takenByName || "",
    takenByPhone: se.takenByPhone || "",
    completedBy: se.completedBy || "",
    completedAt: se.completedAt || null,
    lines: (se.lines || []).map((l: any) => ({
      lineIndex: l.lineIndex,
      itemName: l.itemName,
      serial: l.serial,
      serialMatched: !!l.serialMatched,
      photoCount: (l.photoKeys || []).length,
      by: l.by,
      at: l.at,
      handedOverAt: l.handedOverAt || null,
      handedOverBy: l.handedOverBy || "",
    })),
  };
}

const LIST_FIELDS =
  "invoiceNumber date customerName customerPhone salesExecutive deliveryStatus dispatchType financeProvider items.itemName items.quantity items.serialNumber items.salesExecutive storeExit freightPaidBy freightCharges shippingCharges deliveryPaidBy deliveryCostByUs shippingAddress customerAddress customerCity balanceAmount total paymentMode financeProvider financeDoId payments.mode payments.amount expectedDeliveryDate";

/** One bill as the take-out / handover screens show it. */
function rowOf(r: any) {
  return {
    invoiceNumber: r.invoiceNumber,
    date: String(r.date || "").slice(0, 10),
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    salesExecutive: r.salesExecutive,
    deliveryStatus: r.deliveryStatus,
    dispatchType: r.dispatchType,
    bajaj: /bajaj/i.test(String(r.financeProvider || "")),
    products: productLines(r).map(({ lineIndex, line }) => ({
      lineIndex,
      itemName: line.itemName,
      quantity: Number(line.quantity) || 1,
      serialNumber: line.serialNumber || "",
    })),
    storeExit: metaOf(r),
    // The delivery charge as billed (shown when "Paid by customer" is chosen at handover / delivery).
    billedDelivery: billedDelivery(r),
    // Where the goods go (it can be changed at Send for delivery / a handover our driver takes).
    deliveryAddress: deliveryAddressOf(r),
    // Money the customer still owes, and the Admin's approval to let the goods leave anyway (owner, 2026-11-22).
    due: customerDue(r),
    dueApproval: r.storeExit?.dueApproval || null,
    total: Number(r.total) || 0,
    // Scheduled delivery: the date promised to the customer.
    expectedDeliveryDate: String(r.expectedDeliveryDate || "").slice(0, 10),
  };
}

/**
 * The Scan quick action. The open bills (not yet taken out, not out for delivery, not delivered) of the last 90 days
 * whose product lines carry the scanned serial, each with the matching line. When no open bill has it, the latest
 * already-finished bill that has it is returned as `alreadyDone`, so the screen can say who handed it over and when.
 */
async function findBySerial(scanned: string, actor: { name: string; role: string }) {
  const base: any = {
    type: { $nin: ["proforma", "sales-order", "credit-note"] },
    status: { $ne: "cancelled" },
    date: { $gte: daysAgoIST(90) },
    // At least one line records a serial (a regex on an array field matches when any element matches).
    "items.serialNumber": { $regex: /\S/ },
  };
  const lineOf = (r: any) => productLines(r).find(({ line }) => checkSerialOnBill(scanned, [line]).matched)?.lineIndex;

  const open: any[] = await Invoice.find({
    ...base,
    "storeExit.completedAt": { $exists: false },
    deliveryStatus: { $in: ["pending_handover", "pending_dispatch", "packed"] },
  })
    .select(LIST_FIELDS)
    .sort({ date: -1, createdAt: -1 })
    .limit(1000)
    .lean();
  const hits = open.filter((r) => lineOf(r) !== undefined);
  const notMine = hits.filter((r) => !mayWorkOn(r, actor));
  const usable = hits.filter((r) => mayWorkOn(r, actor));
  if (usable.length > 0) {
    return NextResponse.json({ success: true, data: usable.map((r) => ({ ...rowOf(r), matchedLine: lineOf(r) })) });
  }
  if (notMine.length > 0) {
    return NextResponse.json({
      success: false,
      error: `This product is on bill ${notMine[0].invoiceNumber}, made under ${notMine[0].salesExecutive || "another salesman"}. Only that salesman, a Manager or the Admin can hand it over.`,
    }, { status: 403 });
  }

  const finished: any[] = await Invoice.find({ ...base, $or: [{ "storeExit.completedAt": { $exists: true } }, { deliveryStatus: { $in: ["out_for_delivery", "in-transit", "delivered"] } }] })
    .select("invoiceNumber deliveryStatus deliveredAt storeExit.completedBy storeExit.completedAt storeExit.mode items.itemName items.quantity items.serialNumber")
    .sort({ date: -1, createdAt: -1 })
    .limit(1000)
    .lean();
  const done = finished.find((r) => lineOf(r) !== undefined);
  if (done) {
    return NextResponse.json({
      success: true,
      data: [],
      alreadyDone: {
        invoiceNumber: done.invoiceNumber,
        deliveryStatus: done.deliveryStatus,
        by: done.storeExit?.completedBy || "",
        at: done.storeExit?.completedAt || done.deliveredAt || null,
      },
    });
  }
  return NextResponse.json({ success: true, data: [] });
}

export async function GET(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!ROLES.includes(actor.role)) return NextResponse.json({ success: false, error: "Your role cannot use the store exit check." }, { status: 403 });
    const url = new URL(req.url);
    await connectToDatabase();

    // One bill's due and approval (the handover screen checks it while the Admin decides).
    const dueOf = url.searchParams.get("dueOf");
    if (dueOf) {
      const inv: any = await Invoice.findOne({ invoiceNumber: dueOf }).select("balanceAmount paymentMode financeProvider financeDoId payments storeExit.dueApproval").lean();
      if (!inv) return NextResponse.json({ success: false, error: "Bill not found." }, { status: 404 });
      return NextResponse.json({ success: true, data: { due: customerDue(inv), dueApproval: inv.storeExit?.dueApproval || null } });
    }

    // The Admin's popup: bills waiting for a store-out approval because money is due (owner, 2026-11-22).
    if (url.searchParams.get("dueApprovals") === "1") {
      if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: true, data: [] });
      const rows: any[] = await Invoice.find({ "storeExit.dueApproval.status": "pending" })
        .select("invoiceNumber date customerName customerPhone total paidAmount balanceAmount salesExecutive items.itemName items.quantity storeExit.dueApproval")
        .sort({ "storeExit.dueApproval.requestedAt": -1 })
        .limit(50)
        .lean();
      return NextResponse.json({
        success: true,
        data: rows.map((r) => ({
          invoiceNumber: r.invoiceNumber,
          date: String(r.date || "").slice(0, 10),
          customerName: r.customerName,
          customerPhone: r.customerPhone,
          salesExecutive: r.salesExecutive,
          total: Number(r.total) || 0,
          paid: Number(r.paidAmount) || 0,
          due: Number(r.storeExit?.dueApproval?.amount) || Number(r.balanceAmount) || 0,
          products: (r.items || []).map((it: any) => (Number(it.quantity) > 1 ? `${it.itemName} x${it.quantity}` : it.itemName)),
          requestedBy: r.storeExit?.dueApproval?.requestedBy || "",
          requestedAt: r.storeExit?.dueApproval?.requestedAt || null,
        })),
      });
    }

    // One photo
    const photoOf = url.searchParams.get("invoiceNumber");
    if (photoOf) {
      if (!VIEW_ROLES.includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin and Manager can open these photos." }, { status: 403 });
      const line = Number(url.searchParams.get("line"));
      const n = Math.max(0, Number(url.searchParams.get("n")) || 0);
      const invoice: any = await Invoice.findOne({ invoiceNumber: photoOf }).select("storeExit").lean();
      const entry = (invoice?.storeExit?.lines || []).find((l: any) => l.lineIndex === line);
      const key = entry?.photoKeys?.[n];
      if (!key) return NextResponse.json({ success: false, error: "No store photo here." }, { status: 404 });
      const obj = await bucket().get(key);
      if (!obj) return NextResponse.json({ success: false, error: "The photo file was not found." }, { status: 404 });
      return new Response(obj.body, {
        headers: { "Content-Type": obj.httpMetadata?.contentType || "image/jpeg", "Cache-Control": "private, max-age=300" },
      });
    }

    // The Scan quick action: which open bill carries the scanned serial (and on which product line).
    const scanned = String(url.searchParams.get("serial") || "").trim();
    if (scanned) return await findBySerial(scanned, actor);

    // The list
    const listParam = url.searchParams.get("list");
    const which = listParam === "done" ? "done" : listParam === "handover" ? "handover" : "todo";
    const q = String(url.searchParams.get("q") || "").trim();
    // A bill waiting for its handover stays on the list however old it is (up to 90 days).
    const days = Math.min(90, Math.max(1, Number(url.searchParams.get("days")) || (which === "handover" ? 90 : 14)));
    const query: any = { type: { $nin: ["proforma", "sales-order", "credit-note"] }, status: { $ne: "cancelled" } };
    if (which === "done") query["storeExit.completedAt"] = { $exists: true };
    else if (which === "handover") {
      query["storeExit.completedAt"] = { $exists: false };
      query.deliveryStatus = "pending_handover";
    } else {
      query["storeExit.completedAt"] = { $exists: false };
      // Bills already out for delivery are not waiting to go out. Bills already handed over at the counter (marked
      // Delivered when they were billed) and bills waiting for their immediate handover (their own list) are left out
      // of the plain list too; searching a bill number still finds them.
      query.deliveryStatus = { $nin: q ? ["out_for_delivery", "in-transit"] : ["out_for_delivery", "in-transit", "delivered", "pending_handover"] };
    }
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$or = [{ invoiceNumber: rx }, { customerName: rx }, { customerPhone: rx }];
    } else {
      query.date = { $gte: daysAgoIST(days) };
    }
    const rows: any[] = await Invoice.find(query)
      .select(LIST_FIELDS)
      .sort({ date: -1, createdAt: -1 })
      .limit(150)
      .lean();
    // The handover list shows every salesman all the bills waiting for their handover; the others, his own only.
    const mine = which === "handover" ? rows : rows.filter((r) => mayWorkOn(r, actor));
    const data = mine.map(rowOf);
    return NextResponse.json({ success: true, data, canViewPhotos: VIEW_ROLES.includes(actor.role), today: todayIST() });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in to do this." }, { status: 401 });
    if (!ROLES.includes(actor.role)) return NextResponse.json({ success: false, error: "Your role cannot use the store exit check." }, { status: 403 });
    await connectToDatabase();

    const isJson = (req.headers.get("content-type") || "").includes("application/json");
    if (isJson) {
      const peek = await req.clone().json().catch(() => ({}));
      if (peek.action === "due-request" || peek.action === "due-decide") return await dueAction(peek, actor);
      return await finish(req, actor);
    }

    // ── One product: serial scan + 3 photos (or the group photo of the products leaving now) ──
    const form = await req.formData();
    if (form.get("group") === "1") return await saveGroupPhoto(form, actor);
    const invoiceNumber = String(form.get("invoiceNumber") || "").trim();
    const lineIndex = Number(form.get("lineIndex"));
    const serial = String(form.get("serial") || "").trim();
    const files = form.getAll("file").filter((f): f is File => f instanceof File);
    if (!invoiceNumber || !Number.isInteger(lineIndex)) return NextResponse.json({ success: false, error: "Choose the bill and the product first." }, { status: 400 });
    if (!serial) return NextResponse.json({ success: false, error: "Scan the serial number barcode first; its photo is the first photo." }, { status: 400 });
    if (files.length !== PHOTOS_PER_PRODUCT) {
      return NextResponse.json({ success: false, error: `Send ${PHOTOS_PER_PRODUCT} photos: the serial barcode, then front, back and side (you sent ${files.length}).` }, { status: 400 });
    }
    for (const f of files) {
      if (!TYPES[f.type]) return NextResponse.json({ success: false, error: "Every photo must be a JPG, PNG or WebP image." }, { status: 400 });
      if (f.size > MAX_BYTES) return NextResponse.json({ success: false, error: "A photo is too big (8 MB at most)." }, { status: 400 });
      if (CAMERA_ONLY_ROLES.includes(actor.role) && !/^photo-\d+\.jpg$/.test(f.name)) {
        return NextResponse.json({ success: false, error: "Photos must be taken with the camera, not picked from the gallery." }, { status: 400 });
      }
    }

    const invoice: any = await Invoice.findOne({ invoiceNumber });
    if (!invoice) return NextResponse.json({ success: false, error: "Bill not found." }, { status: 404 });
    if (invoice.status === "cancelled") return NextResponse.json({ success: false, error: "This bill is cancelled." }, { status: 409 });
    if (!mayWorkOn(invoice, actor)) {
      return NextResponse.json({ success: false, error: "This bill was not made under your name." }, { status: 403 });
    }
    if (invoice.storeExit?.completedAt) return NextResponse.json({ success: false, error: "This bill is already taken out of the store." }, { status: 409 });
    if (dueBlocked(invoice)) return dueRefusal(invoice);
    const target = productLines(invoice).find((p) => p.lineIndex === lineIndex);
    if (!target) return NextResponse.json({ success: false, error: "That product is not on this bill." }, { status: 400 });
    if ((invoice.storeExit?.lines || []).some((l: any) => l.lineIndex === lineIndex && l.handedOverAt)) {
      return NextResponse.json({ success: false, error: `"${target.line.itemName}" is already handed over.` }, { status: 409 });
    }

    // The scanned serial must be one sold on this product's line (when the line records serial numbers).
    const check = checkSerialOnBill(serial, [target.line]);
    if (check.billHasSerials && !check.matched) {
      return NextResponse.json({ success: false, error: `The scanned serial number (${serial}) is not on "${target.line.itemName}". Scan the product that was sold.` }, { status: 400 });
    }

    const r2 = bucket();
    if (!r2) return NextResponse.json({ success: false, error: "Photo storage is not set up." }, { status: 500 });
    const stamp = Date.now();
    const safe = invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "_");
    const keys: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const key = `store-exit/${safe}-${stamp}-L${lineIndex}-${i + 1}.${TYPES[files[i].type]}`;
      await r2.put(key, await files[i].arrayBuffer(), {
        httpMetadata: { contentType: files[i].type },
        customMetadata: { invoiceNumber, uploadedBy: actor.name },
      });
      keys.push(key);
    }

    const earlier: any[] = invoice.storeExit?.lines || [];
    const old = earlier.find((l) => l.lineIndex === lineIndex);
    const lines = [
      ...earlier.filter((l) => l.lineIndex !== lineIndex),
      { lineIndex, itemName: target.line.itemName, serial, serialMatched: check.matched, photoKeys: keys, by: actor.name, at: new Date() },
    ].sort((a, b) => a.lineIndex - b.lineIndex);
    await Invoice.updateOne({ _id: invoice._id }, { $set: { "storeExit.lines": lines } });
    for (const k of old?.photoKeys || []) await r2.delete(k).catch(() => {});

    return NextResponse.json({ success: true, data: { lineIndex, serialMatched: check.matched, doneLines: lines.length, totalLines: productLines(invoice).length } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

async function finish(req: Request, actor: { id: string; name: string; role: string }) {
  const body = await req.json().catch(() => ({}));
  const invoiceNumber = String(body.invoiceNumber || "").trim();
  // "selfpart": a scheduled-delivery bill whose customer takes some products now (owner, 2026-11-22).
  const mode = body.mode === "delivery" ? "delivery" : body.mode === "self" ? "self" : body.mode === "handover" ? "handover" : body.mode === "selfpart" ? "selfpart" : "";
  if (body.action !== "finish" || !invoiceNumber || !mode) return NextResponse.json({ success: false, error: "Choose how the goods leave the store." }, { status: 400 });

  const invoice: any = await Invoice.findOne({ invoiceNumber });
  if (!invoice) return NextResponse.json({ success: false, error: "Bill not found." }, { status: 404 });
  if (invoice.status === "cancelled") return NextResponse.json({ success: false, error: "This bill is cancelled." }, { status: 409 });
  if (!mayWorkOn(invoice, actor)) {
    return NextResponse.json({ success: false, error: "This bill was not made under your name." }, { status: 403 });
  }
  if (invoice.storeExit?.completedAt) return NextResponse.json({ success: false, error: "This bill is already taken out of the store." }, { status: 409 });
  if (dueBlocked(invoice)) return dueRefusal(invoice);

  // Who pays the delivery (asked again at handover and at send for delivery): saved with the bill, never changing its total.
  let chargeRecord: Record<string, any> = {};
  if (mode === "handover" || mode === "delivery") {
    const previous = mode === "handover" && invoice.deliveryPaidBy === "us" ? Number(invoice.deliveryCostByUs) || 0 : 0;
    const charge = deliveryChargeRecord(body, actor.name, previous);
    if (!charge.ok) return NextResponse.json({ success: false, error: charge.error }, { status: 400 });
    chargeRecord = charge.record;
    // Handover paid by us: the driver who took it is counted on Delivery Boy Status.
    if (mode === "handover" && charge.record.deliveryPaidBy === "us") {
      chargeRecord.driverName = String(body.driverName || "").trim();
      const phone = String(body.driverPhone || "").replace(/\D/g, "").slice(-10);
      if (phone) chargeRecord.driverPhone = phone;
    }
  }

  // A changed delivery address (Send for delivery, or a handover our driver takes): the bill's delivery address only.
  let logAddress: () => Promise<any> = async () => {};
  if (body.newAddress && (mode === "delivery" || (mode === "handover" && chargeRecord.deliveryPaidBy === "us"))) {
    const addr = deliveryAddressRecord(body.newAddress);
    if (!addr.ok) return NextResponse.json({ success: false, error: addr.error }, { status: 400 });
    const oldAddress = deliveryAddressOf(invoice);
    if (addr.text !== oldAddress) {
      Object.assign(chargeRecord, addr.record);
      // Written to the bill's history once the goods have actually left (below).
      logAddress = () => AuditLog.create({
        action: "delivery.address.change",
        entityType: "Invoice",
        entityRef: invoiceNumber,
        entityId: String(invoice._id),
        partyName: invoice.customerName || "",
        reason: `Delivery address changed from "${oldAddress || "—"}" to "${addr.text}"`,
        performedBy: actor.name,
        performedByUserId: actor.id,
        performedByRole: actor.role,
        pinVerified: false,
        metadata: { from: oldAddress, to: addr.text, mode },
      }).catch(() => {});
    }
  }

  // Immediate handover, in one go or in parts: the products checked now are handed over; the bill is Delivered once
  // every product has been handed over.
  if (mode === "selfpart") {
    const takenByName = String(body.takenByName || "").trim();
    const takenByPhone = String(body.takenByPhone || "").replace(/\D/g, "").slice(-10);
    if (!takenByName) return NextResponse.json({ success: false, error: "Write the name of the person taking the goods." }, { status: 400 });
    if (takenByPhone.length !== 10) return NextResponse.json({ success: false, error: "Enter a valid 10-digit mobile number of the person taking the goods." }, { status: 400 });
    return await handOver(invoice, actor, {}, { scheduled: true, takenByName, takenByPhone });
  }
  if (mode === "handover") {
    const res = await handOver(invoice, actor, chargeRecord);
    if (res.status === 200) await logAddress();
    return res;
  }

  const done = new Set((invoice.storeExit?.lines || []).map((l: any) => l.lineIndex));
  const missing = productLines(invoice).filter((p) => !done.has(p.lineIndex));
  if (missing.length > 0) {
    return NextResponse.json({ success: false, error: `Check every product first. Still to do: ${missing.map((m) => m.line.itemName).join(", ")}.` }, { status: 400 });
  }

  const challan: any = await DeliveryChallan.findOne({ invoiceNumber });
  const now = new Date();
  const record: Record<string, any> = { "storeExit.mode": mode, "storeExit.completedBy": actor.name, "storeExit.completedAt": now, ...chargeRecord };
  let data: any = {};

  if (mode === "self") {
    const takenByName = String(body.takenByName || "").trim();
    const takenByPhone = String(body.takenByPhone || "").replace(/\D/g, "").slice(-10);
    if (!takenByName) return NextResponse.json({ success: false, error: "Write the name of the person taking the goods." }, { status: 400 });
    if (takenByPhone.length !== 10) return NextResponse.json({ success: false, error: "Enter a valid 10-digit mobile number of the person taking the goods." }, { status: 400 });
    Object.assign(record, {
      "storeExit.takenByName": takenByName,
      "storeExit.takenByPhone": takenByPhone,
      deliveryStatus: "delivered",
      receivedBySelf: true,
      receivedBySelfBy: actor.name,
    });
    if (!invoice.deliveredAt) record.deliveredAt = now;
    await Invoice.updateOne({ _id: invoice._id }, { $set: record });
    if (challan) {
      challan.status = "delivered";
      if (!challan.deliveredAt) challan.deliveredAt = now;
      await challan.save();
    }
    data = { invoiceNumber, deliveryStatus: "delivered", receivedBySelf: true, takenByName };
  } else {
    const driverName = String(body.driverName || "").trim();
    const driverPhone = String(body.driverPhone || "").trim();
    const vehicleNo = String(body.vehicleNo || "").trim();
    if (!driverName) return NextResponse.json({ success: false, error: "Please enter the delivery driver's name." }, { status: 400 });
    if (driverPhone.replace(/\D/g, "").length !== 10) return NextResponse.json({ success: false, error: "Please enter a valid 10-digit driver mobile number." }, { status: 400 });
    const result = await markOutForDelivery(invoice, challan, { driverName, driverPhone, vehicleNo });
    if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
    await Invoice.updateOne({ _id: invoice._id }, { $set: record });
    data = result.data;
  }

  await AuditLog.create({
    action: "store.exit",
    entityType: "Invoice",
    entityRef: invoiceNumber,
    entityId: String(invoice._id),
    partyName: invoice.customerName || "",
    amount: Number(invoice.total) || 0,
    reason: mode === "self" ? "Taken out of the store by the customer in person" : "Taken out of the store for delivery",
    performedBy: actor.name,
    performedByUserId: actor.id,
    performedByRole: actor.role,
    pinVerified: false,
    metadata: { mode, products: (invoice.storeExit?.lines || []).length, serialsMatched: (invoice.storeExit?.lines || []).every((l: any) => l.serialMatched) },
  }).catch(() => {});

  await logAddress();
  return NextResponse.json({ success: true, mode, data });
}

/**
 * Immediate handover of the products checked (scan + photos) and not yet handed over. When that leaves nothing on the
 * bill to hand over, the bill becomes Delivered, as the one-go handover always did; otherwise it stays on the handover
 * list with the rest still to give.
 */
async function handOver(
  invoice: any,
  actor: { id: string; name: string; role: string },
  chargeRecord: Record<string, any> = {},
  // A scheduled-delivery bill whose customer takes some products now: who takes them (owner, 2026-11-22).
  part?: { scheduled: true; takenByName: string; takenByPhone: string }
) {
  const invoiceNumber = invoice.invoiceNumber;
  if (part ? ["out_for_delivery", "in-transit", "delivered"].includes(String(invoice.deliveryStatus)) : invoice.deliveryStatus !== "pending_handover") {
    if (part) return NextResponse.json({ success: false, error: "This bill is already out for delivery or delivered." }, { status: 409 });
    return NextResponse.json({ success: false, error: "This bill was not billed as an Immediate Handover. Choose how the goods leave the store." }, { status: 400 });
  }
  const now = new Date();
  const products = productLines(invoice);
  const lines: any[] = (invoice.storeExit?.lines || []).map((l: any) => ({ ...l }));
  const handingNow = lines.filter((l) => !l.handedOverAt && products.some((p) => p.lineIndex === l.lineIndex));
  if (handingNow.length === 0) {
    return NextResponse.json({ success: false, error: "Scan and photograph the products the customer is taking first." }, { status: 400 });
  }
  for (const l of handingNow) {
    l.handedOverAt = now;
    l.handedOverBy = actor.name;
    if (part) {
      l.takenByName = part.takenByName;
      l.takenByPhone = part.takenByPhone;
    }
  }
  const handed = new Set(lines.filter((l) => l.handedOverAt).map((l) => l.lineIndex));
  const remaining = products.filter((p) => !handed.has(p.lineIndex));

  const record: Record<string, any> = { "storeExit.lines": lines, ...chargeRecord };
  let data: any;
  if (remaining.length === 0) {
    Object.assign(record, {
      "storeExit.mode": part ? "self" : "handover",
      "storeExit.completedBy": actor.name,
      "storeExit.completedAt": now,
      "storeExit.takenByName": part ? part.takenByName : invoice.customerName || "",
      "storeExit.takenByPhone": part ? part.takenByPhone : String(invoice.customerPhone || "").replace(/\D/g, "").slice(-10),
      deliveryStatus: "delivered",
      receivedBySelf: true,
      receivedBySelfBy: actor.name,
    });
    if (!invoice.deliveredAt) record.deliveredAt = now;
    await Invoice.updateOne({ _id: invoice._id }, { $set: record });
    const challan: any = await DeliveryChallan.findOne({ invoiceNumber });
    if (challan) {
      challan.status = "delivered";
      if (!challan.deliveredAt) challan.deliveredAt = now;
      await challan.save();
    }
    data = { invoiceNumber, deliveryStatus: "delivered", receivedBySelf: true, handover: true, handedNow: handingNow.length, remaining: 0 };
  } else {
    await Invoice.updateOne({ _id: invoice._id }, { $set: record });
    data = { invoiceNumber, deliveryStatus: part ? invoice.deliveryStatus || "pending_dispatch" : "pending_handover", handover: !part, handedNow: handingNow.length, remaining: remaining.length };
  }

  await AuditLog.create({
    action: part ? (remaining.length === 0 ? "store.self.complete" : "store.self.part") : remaining.length === 0 ? "store.handover" : "store.handover.part",
    entityType: "Invoice",
    entityRef: invoiceNumber,
    reason:
      remaining.length === 0
        ? `${part ? `Taken by ${part.takenByName}` : "Immediate handover"} complete: ${handingNow.map((l) => l.itemName).join(", ")} handed over now`
        : `${part ? `Customer took some now (${part.takenByName})` : "Part handover"}: ${handingNow.map((l) => l.itemName).join(", ")} handed over; still to hand over: ${remaining.map((r) => r.line.itemName).join(", ")}`,
    performedBy: actor.name,
    performedByUserId: actor.id,
    performedByRole: actor.role,
    pinVerified: false,
    metadata: { handedNow: handingNow.map((l) => ({ lineIndex: l.lineIndex, serial: l.serial })), remaining: remaining.map((r) => r.lineIndex) },
  }).catch(() => {});

  return NextResponse.json({ success: true, data });
}

const inr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

function dueRefusal(invoice: any) {
  const a = invoice.storeExit?.dueApproval;
  const due = customerDue(invoice);
  const why =
    a?.status === "pending"
      ? "The Admin has been asked; wait for the approval."
      : a?.status === "rejected"
      ? `The Admin did not approve${a.note ? `: ${a.note}` : ""}.`
      : "Ask the Admin to approve.";
  return NextResponse.json({ success: false, dueBlocked: true, due, error: `${inr(due)} is still due on bill ${invoice.invoiceNumber}. ${why}` }, { status: 403 });
}

/**
 * A bill with money due (owner, 2026-11-22): the staff asks the Admin (`due-request`, the Admins get a notification
 * and the popup), the Admin approves or rejects (`due-decide`). Kept on the bill as storeExit.dueApproval.
 */
async function dueAction(body: any, actor: { id: string; name: string; role: string }) {
  const invoiceNumber = String(body.invoiceNumber || "").trim();
  const invoice: any = await Invoice.findOne({ invoiceNumber }).select("invoiceNumber customerName customerPhone total balanceAmount paymentMode financeProvider financeDoId payments storeExit status salesExecutive").lean();
  if (!invoice) return NextResponse.json({ success: false, error: "Bill not found." }, { status: 404 });
  const due = customerDue(invoice);
  const now = new Date();

  if (body.action === "due-request") {
    if (due <= 0) return NextResponse.json({ success: true, data: { due: 0 } });
    const cur = invoice.storeExit?.dueApproval;
    if (cur?.status === "approved" && (Number(cur.amount) || 0) >= due - 0.5) return NextResponse.json({ success: true, data: { dueApproval: cur } });
    const approval = { status: "pending", amount: due, requestedBy: actor.name, requestedAt: now };
    await Invoice.updateOne({ _id: invoice._id }, { $set: invoice.storeExit ? { "storeExit.dueApproval": approval } : { storeExit: { dueApproval: approval } } });
    await notifyAdmins({
      type: "approval_request",
      title: `Store-out approval: ${inr(due)} due on ${invoiceNumber}`,
      message: `${invoice.customerName || "Customer"} · bill ${inr(invoice.total)} · due ${inr(due)} · asked by ${actor.name}`,
      link: `/invoice?id=${encodeURIComponent(invoiceNumber)}`,
      createdBy: actor.name,
      refType: "store-exit-due",
      refId: invoiceNumber,
    });
    return NextResponse.json({ success: true, data: { dueApproval: approval } });
  }

  // due-decide
  if (!["admin", "superadmin"].includes(actor.role)) return NextResponse.json({ success: false, error: "Only the Admin can approve this." }, { status: 403 });
  const decision = body.decision === "approve" ? "approved" : body.decision === "reject" ? "rejected" : "";
  if (!decision) return NextResponse.json({ success: false, error: "Approve or reject." }, { status: 400 });
  const prev = invoice.storeExit?.dueApproval || {};
  const approval = { ...prev, status: decision, amount: due, decidedBy: actor.name, decidedAt: now, note: String(body.note || "").slice(0, 300) };
  await Invoice.updateOne({ _id: invoice._id }, { $set: invoice.storeExit ? { "storeExit.dueApproval": approval } : { storeExit: { dueApproval: approval } } });
  await AuditLog.create({
    action: decision === "approved" ? "store.exit.due.approve" : "store.exit.due.reject",
    entityType: "Invoice",
    entityRef: invoiceNumber,
    entityId: String(invoice._id),
    partyName: invoice.customerName || "",
    amount: due,
    reason: `${decision === "approved" ? "Approved" : "Rejected"} taking the goods out with ${inr(due)} due${approval.note ? `: ${approval.note}` : ""}`,
    performedBy: actor.name,
    performedByUserId: actor.id,
    performedByRole: actor.role,
    pinVerified: false,
    metadata: { due, requestedBy: prev.requestedBy || "" },
  }).catch(() => {});
  return NextResponse.json({ success: true, data: { dueApproval: approval } });
}

/** The group photo of the products leaving now (one per sitting), kept with the bill's store-exit photos. */
async function saveGroupPhoto(form: FormData, actor: { id: string; name: string; role: string }) {
  const invoiceNumber = String(form.get("invoiceNumber") || "").trim();
  const file = form.get("file");
  if (!invoiceNumber || !(file instanceof File)) return NextResponse.json({ success: false, error: "Take the group photo first." }, { status: 400 });
  if (!TYPES[file.type]) return NextResponse.json({ success: false, error: "The photo must be a JPG, PNG or WebP image." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ success: false, error: "The photo is too big (8 MB at most)." }, { status: 400 });
  const invoice: any = await Invoice.findOne({ invoiceNumber }).select("_id storeExit salesExecutive items").lean();
  if (!invoice) return NextResponse.json({ success: false, error: "Bill not found." }, { status: 404 });
  if (!mayWorkOn(invoice, actor)) return NextResponse.json({ success: false, error: "This bill was not made under your name." }, { status: 403 });
  const r2 = bucket();
  if (!r2) return NextResponse.json({ success: false, error: "Photo storage is not set up." }, { status: 500 });
  const key = `store-exit/${invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "_")}-group-${Date.now()}.${TYPES[file.type]}`;
  await r2.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type }, customMetadata: { invoiceNumber, uploadedBy: actor.name } });
  if (invoice.storeExit) await Invoice.updateOne({ _id: invoice._id }, { $push: { "storeExit.groupPhotoKeys": key } });
  else await Invoice.updateOne({ _id: invoice._id }, { $set: { storeExit: { groupPhotoKeys: [key] } } });
  return NextResponse.json({ success: true, data: { key } });
}

