import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connectToDatabase from "@/lib/db";
import InventoryAudit from "@/models/InventoryAudit";
import Item from "@/models/Item";
import User from "@/models/User";
import { getActor, SessionActor } from "@/lib/requirePermission";
import { todayInIndia } from "@/lib/today";
import { isMobileProduct } from "@/lib/mobile-product";
import { needsBrand } from "@/lib/brand-names";
import { readStock } from "@/lib/repo/stock/shadow-read";
import { auditKindOf, cleanLocations, locationTotal } from "@/lib/audit-locations";
import { alikeKey, alikePattern, isScanAudit, isScanPlace, scanKey, scanLocations } from "@/lib/audit-scan";
import SerialNumber from "@/models/SerialNumber";
import { qrParts } from "@/lib/delivery-serial";
import { imeiOf } from "@/lib/imei";
import Invoice from "@/models/Invoice";
import PurchaseEntry from "@/models/PurchaseEntry";
import AuditLog from "@/models/AuditLog";
import { makePhotoCode, photoLinkSecret } from "@/lib/photo-link";
import type { AuditReportSummary } from "@/lib/audit-report";

/** "Already counted today by Ansh at 3:40 PM (Display): VIVO Y29" for a code scanned again. */
function alreadyText(code: string, line: any): string {
  const sc = (line?.scans || []).find((x: any) => alikeKey(x.code) === alikeKey(code)) || {};
  const at = sc.at ? new Date(sc.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "";
  const place = { display: "Display", drawer: "Drawer", godam: "Godam", taramandal: "Taramandal", gida: "GIDA" }[String(sc.place)] || "";
  return `${code} is already counted today${sc.by ? ` by ${sc.by}` : ""}${at ? ` at ${at}` : ""}${place ? ` (${place})` : ""}: ${line?.productName || ""}.`;
}

/** The product's brand on each audit line (read from the catalog now, so the audit list can be opened brand by brand). */
async function withBrands(audit: any) {
  if (!audit?.items?.length) return audit;
  const ids = audit.items.map((i: any) => i.productId).filter((x: any) => mongoose.isValidObjectId(x));
  const rows: any[] = await Item.find({ _id: { $in: ids } }).select("brand").lean();
  const brand = new Map(rows.map((r) => [String(r._id), needsBrand(r.brand) ? "" : String(r.brand).trim()]));
  return { ...audit, items: audit.items.map((i: any) => ({ ...i, brand: brand.get(String(i.productId)) || "" })) };
}

/** Today's audit of one kind: Mobile, Electronic (everything but phones), or the older full daily one. */
const kindFilter = (kind: string) =>
  kind === "mobile" || kind === "electronic" ? { kind } : { kind: { $nin: ["mobile", "electronic"] } };

/** Roles that can run the Live Audit without being granted it one by one. */
const AUDIT_ROLES = ["admin", "superadmin", "manager", "cashier", "warehouse"];
/** Roles that can only look at audits (and the admin grants nothing to them). */
const VIEW_ROLES = ["accounts"];
const isAdmin = (a: SessionActor) => ["admin", "superadmin"].includes(a.role);

async function canAudit(actor: SessionActor): Promise<boolean> {
  if (AUDIT_ROLES.includes(actor.role)) return true;
  if (!mongoose.isValidObjectId(actor.id)) return false;
  const u: any = await User.findById(actor.id).select("liveAuditAccess status").lean();
  return !!u && u.liveAuditAccess === true && u.status !== "inactive";
}

function progress(a: any) {
  const items: any[] = a?.items || [];
  const counted = items.filter((i) => i.counted).length;
  return { total: items.length, counted };
}

/** An audit without its (large) item list, plus how far it has got. */
function summary(a: any) {
  if (!a) return null;
  const { items, ...rest } = a;
  return { ...rest, ...progress(a) };
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    await connectToDatabase();
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in." }, { status: 401 });
    const allowed = await canAudit(actor);
    const today = todayInIndia();

    // Dashboard card: today's audit and whether this user can run it.
    if (searchParams.get("checkPending") === "true") {
      // The audit reads go through the read:stock switch (lib/repo/stock/shadow-read.ts); the user look-ups above
      // (Live Audit access) still read MongoDB.
      const todayAudit: any = await readStock("inventoryAudits.forDay", { date: today, kind: "all" });
      const todayMobileAudit: any = await readStock("inventoryAudits.forDay", { date: today, kind: "mobile" });
      const todayElectronicAudit: any = await readStock("inventoryAudits.forDay", { date: today, kind: "electronic" });
      const pending = !todayAudit || todayAudit.status === "In Progress";
      return NextResponse.json({
        success: true,
        canAudit: allowed,
        isAdmin: isAdmin(actor),
        pending,
        auditPending: pending,
        todayAudit: summary(todayAudit),
        todayMobileAudit: summary(todayMobileAudit),
        todayElectronicAudit: summary(todayElectronicAudit),
      });
    }

    // Admin: who has been granted the Live Audit.
    if (searchParams.get("access") === "1") {
      if (!isAdmin(actor)) return NextResponse.json({ success: false, error: "Only the Admin can manage audit access." }, { status: 403 });
      const users: any[] = await User.find({ status: { $ne: "inactive" } }).select("name email role designation liveAuditAccess").sort({ name: 1 }).lean();
      return NextResponse.json({
        success: true,
        data: users.map((u) => ({
          _id: String(u._id),
          name: u.name,
          role: u.role,
          designation: u.designation || "",
          byRole: AUDIT_ROLES.includes(String(u.role).toLowerCase()),
          granted: u.liveAuditAccess === true,
        })),
      });
    }

    if (!allowed && !VIEW_ROLES.includes(actor.role)) {
      return NextResponse.json({ success: false, error: "You do not have access to the Live Audit." }, { status: 403 });
    }

    // The WhatsApp report of a finished audit (owner, 2026-11-21): the figures and the link to the full report.
    const reportId = searchParams.get("report");
    if (reportId) {
      if (!mongoose.isValidObjectId(reportId)) return NextResponse.json({ success: false, error: "Bad audit id" }, { status: 400 });
      const a: any = await InventoryAudit.findById(reportId).lean();
      if (!a) return NextResponse.json({ success: false, error: "Audit not found" }, { status: 404 });
      const kind = a.kind || "all";
      const prev: any = await InventoryAudit.findOne({ kind, auditDate: { $lt: a.auditDate }, status: { $ne: "In Progress" } })
        .sort({ auditDate: -1 })
        .select("auditDate totalPhysical")
        .lean();
      // Pieces of this kind billed after the previous audit's day up to this audit's day (only this day when none).
      const from = prev?.auditDate || (() => {
        const [y, m, d] = String(a.auditDate).split("-").map(Number);
        return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
      })();
      const bills: any[] = await Invoice.find({
        date: { $gt: from, $lte: a.auditDate },
        status: { $ne: "cancelled" },
        type: { $nin: ["proforma", "credit-note", "sales-order"] },
      })
        .select("items.itemId items.itemName items.quantity items.hsn")
        .lean();
      const ids = [...new Set(bills.flatMap((b) => (b.items || []).map((it: any) => String(it.itemId || ""))).filter((x) => mongoose.isValidObjectId(x)))];
      const cat = new Map((await Item.find({ _id: { $in: ids } }).select("name category brand hsnCode").lean()).map((p: any) => [String(p._id), p]));
      let sold = 0;
      for (const b of bills) {
        for (const it of b.items || []) {
          const p: any = cat.get(String(it.itemId || "")) || { name: it.itemName, hsnCode: it.hsn };
          const mobile = isMobileProduct(p);
          if (kind === "all" || (kind === "mobile" ? mobile : !mobile)) sold += Number(it.quantity) || 0;
        }
      }
      const items: any[] = a.items || [];
      const summary: AuditReportSummary = {
        date: a.auditDate,
        by: a.completedBy || a.auditor || "",
        kind,
        piecesToday: items.reduce((t, i) => t + (Number(i.physicalStock) || 0), 0),
        systemToday: items.reduce((t, i) => t + (Number(i.expectedStock) || 0), 0),
        piecesYesterday: prev ? Number(prev.totalPhysical) || 0 : null,
        yesterdayDate: prev?.auditDate || null,
        soldSince: sold,
        mismatches: items
          .filter((i) => (Number(i.difference) || 0) !== 0)
          .map((i) => ({ name: String(i.productName || ""), system: Number(i.expectedStock) || 0, found: Number(i.physicalStock) || 0 })),
        url: `${new URL(req.url).origin}/a/${await makePhotoCode(`A:${String(a._id)}`, photoLinkSecret())}`,
      };
      return NextResponse.json({ success: true, data: summary });
    }

    const id = searchParams.get("id");
    if (id) {
      if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, error: "Bad audit id" }, { status: 400 });
      // An ObjectId's hex is the same id in any case; D1 keeps it in lower case.
      const audit = await readStock("inventoryAudits.byId", { id: /^[0-9a-f]{24}$/i.test(id) ? id.toLowerCase() : id });
      if (!audit) return NextResponse.json({ success: false, error: "Audit not found" }, { status: 404 });
      return NextResponse.json({ success: true, data: await withBrands(audit) });
    }

    // The history (newest 200, optionally one date): each audit without its lines, with `total` and `counted`.
    const audits = await readStock("inventoryAudits.list", { date: searchParams.get("date") });
    return NextResponse.json({ success: true, data: audits });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    await connectToDatabase();
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in." }, { status: 401 });
    if (!(await canAudit(actor))) {
      return NextResponse.json({ success: false, error: "You do not have access to the Live Audit." }, { status: 403 });
    }
    const today = todayInIndia();

    // Open today's audit (or carry on with the one already started): a snapshot of
    // every product with the stock the system expects right now.
    if (body.action === "start") {
      const warehouse = String(body.warehouse || "");
      const kind = auditKindOf(body.kind);
      const existing: any = await InventoryAudit.findOne({ auditDate: today, ...kindFilter(kind) }).sort({ createdAt: -1 }).lean();
      if (existing) {
        // A Mobile audit that is still being counted picks up any phone it missed (the phone list is
        // worked out when the audit starts), so continuing it never leaves a phone out.
        if (kind === "mobile" && existing.status === "In Progress") {
          // An audit started before the phone rule was tightened can hold things that are not phones (a heater, a TV):
          // they are taken out now, so the list is phones only.
          const heldIds = (existing.items || []).map((i: any) => i.productId).filter((x: any) => mongoose.isValidObjectId(x));
          const held: any[] = await Item.find({ _id: { $in: heldIds } }).select("name category brand hsnCode").lean();
          const notPhones = held.filter((p) => !isMobileProduct(p)).map((p) => String(p._id));
          if (notPhones.length > 0) {
            await InventoryAudit.updateOne({ _id: existing._id, status: "In Progress" }, { $pull: { items: { productId: { $in: notPhones } } } });
            const left: any = await InventoryAudit.findById(existing._id).lean();
            await InventoryAudit.updateOne({ _id: existing._id }, { $set: { totalExpected: (left?.items || []).reduce((t: number, i: any) => t + (Number(i.expectedStock) || 0), 0) } });
            existing.items = left?.items || [];
          }
          const have = new Set((existing.items || []).map((i: any) => i.productId));
          const idsNow: string[] = Array.isArray(body.productIds) ? body.productIds.filter((x: any) => mongoose.isValidObjectId(x)) : [];
          const all: any[] = await Item.find({ status: { $ne: "inactive" }, ...(idsNow.length ? { _id: { $in: idsNow } } : {}) })
            .select("name vpCode code category brand hsnCode currentStock")
            .sort({ name: 1 })
            .lean();
          const missing = all.filter((p) => isMobileProduct(p) && !have.has(String(p._id)));
          if (missing.length > 0) {
            const extra = missing.map((p) => ({
              productId: String(p._id),
              productName: p.name,
              vpCode: p.vpCode || p.code || "",
              category: p.category || "",
              expectedStock: Number(p.currentStock) || 0,
              physicalStock: 0,
              difference: 0,
              condition: "Good",
              counted: false,
            }));
            await InventoryAudit.updateOne({ _id: existing._id, status: "In Progress" }, { $push: { items: { $each: extra } } });
            const refreshed: any = await InventoryAudit.findById(existing._id).lean();
            return NextResponse.json({ success: true, data: await withBrands(refreshed), resumed: true, added: extra.length });
          }
        }
        if (kind === "mobile" && existing.status === "In Progress") {
          const fresh: any = await InventoryAudit.findById(existing._id).lean();
          return NextResponse.json({ success: true, data: await withBrands(fresh || existing), resumed: true });
        }
        return NextResponse.json({ success: true, data: await withBrands(existing), resumed: true });
      }

      const ids: string[] = Array.isArray(body.productIds) ? body.productIds.filter((x: any) => mongoose.isValidObjectId(x)) : [];
      const filter: any = { status: { $ne: "inactive" } };
      if (ids.length) filter._id = { $in: ids };
      let products: any[] = await Item.find(filter).select("name vpCode code category brand hsnCode currentStock").sort({ name: 1 }).lean();
      // The Mobile audit counts the phones only; the server picks them, not the form.
      if (kind === "mobile") products = products.filter((p) => isMobileProduct(p));
      // The Electronic audit counts everything that is not a phone.
      if (kind === "electronic") products = products.filter((p) => !isMobileProduct(p));
      if (!products.length) {
        return NextResponse.json({ success: false, error: kind === "mobile" ? "No mobile products found to audit." : "No products to audit." }, { status: 400 });
      }

      const items = products.map((p) => {
        const expected = Number(p.currentStock) || 0;
        return {
          productId: String(p._id),
          productName: p.name,
          vpCode: p.vpCode || p.code || "",
          category: p.category || "",
          expectedStock: expected,
          physicalStock: 0,
          difference: 0,
          condition: "Good",
          counted: false,
        };
      });
      const audit = await InventoryAudit.create({
        auditDate: today,
        auditor: actor.name,
        auditorId: actor.id,
        warehouse,
        kind,
        category: kind === "mobile" ? "Mobiles" : kind === "electronic" ? "Electronics" : "All Categories",
        items,
        totalExpected: items.reduce((s, i) => s + i.expectedStock, 0),
        status: "In Progress",
        completionTime: "",
      });
      return NextResponse.json({ success: true, data: await withBrands(audit.toObject()) });
    }

    // Mobile / Electronic audit: one scan per piece (owner, 2026-11-21). The code is matched to its product by the saved
    // serial numbers (an unknown code: the screen asks which product and the code is saved as its serial number); a
    // code already scanned in this audit, or already sold, is not counted. The place-wise count is the scans per place.
    if (body.action === "scan" || body.action === "unscan") {
      if (!mongoose.isValidObjectId(body.auditId)) return NextResponse.json({ success: false, error: "Bad audit id" }, { status: 400 });
      const audit: any = await InventoryAudit.findById(body.auditId);
      if (!audit) return NextResponse.json({ success: false, error: "Audit not found" }, { status: 404 });
      if (audit.status !== "In Progress") return NextResponse.json({ success: false, error: "This audit is already finalised." }, { status: 409 });
      let code = scanKey(body.code);
      // Mobile audit (owner, 2026-11-23): only the phone's IMEI counts (scanned or typed, 15 digits with a valid check
      // digit); every other barcode on the box is refused.
      if (body.action === "scan" && audit.kind === "mobile") {
        const im = imeiOf(body.code);
        if (!im) {
          return NextResponse.json(
            { success: false, error: body.manual ? "That is not a valid IMEI (15 digits). Check the number on the box and type it again." : "Scan the IMEI barcode (IMEI1: 86…), or type the IMEI." },
            { status: 400 }
          );
        }
        code = im;
      }
      // A QR code made of parts (Bajaj: "I55718178/410701/.../SN48102"): when a part of 8+ characters is inside a saved
      // serial number, the scan stands for that serial (so the same box is never counted twice).
      if (body.action === "scan" && /[\/|;,]/.test(String(body.code || ""))) {
        for (const part of qrParts(String(body.code))) {
          if (part.length < 8) continue;
          const pat = new RegExp(alikePattern(part).source.replace(/^\^|\$$/g, ""), "i");
          const hit: any = await SerialNumber.findOne({ serialNumber: { $regex: pat } }).select("serialNumber").lean();
          if (hit) {
            code = scanKey(hit.serialNumber);
            break;
          }
        }
      }
      if (code.length < 4) return NextResponse.json({ success: false, error: "That barcode could not be read. Scan again." }, { status: 400 });
      // A QR code that is only a website link (e.g. the e-waste page printed on every Realme box) is no serial number
      // (owner, 2026-11-22): it would make every box look like the same piece.
      if (body.action === "scan" && /^(https?:\/\/|www\.)/i.test(String(body.code || "").trim()) && !/\d/.test(code)) {
        return NextResponse.json({ success: false, error: "This QR code is a website link, not a serial number. Scan the IMEI / serial number barcode." }, { status: 400 });
      }
      const lineOf = (pid: string) => audit.items.find((i: any) => String(i.productId) === pid);

      // The line's count again from its scans as now saved (two people may scan at once; each scan is one atomic push).
      const saveLine = async (pid: string) => {
        const fresh: any = await InventoryAudit.findById(body.auditId).select("items").lean();
        const line = (fresh?.items || []).find((i: any) => String(i.productId) === pid);
        if (!line) return null;
        const loc = scanLocations(line.scans, Number(line.locations?.notBilled) || 0, audit.kind);
        const phys = locationTotal(loc);
        const difference = phys - (Number(line.expectedStock) || 0);
        await InventoryAudit.updateOne(
          { _id: body.auditId, status: "In Progress" },
          {
            $set: {
              "items.$[it].locations": loc,
              "items.$[it].physicalStock": phys,
              "items.$[it].difference": difference,
              "items.$[it].counted": true,
              "items.$[it].countedBy": actor.name,
              "items.$[it].countedAt": new Date(),
            },
          },
          { arrayFilters: [{ "it.productId": pid }] }
        );
        return { productId: pid, productName: line.productName, expectedStock: Number(line.expectedStock) || 0, scans: line.scans || [], locations: loc, physicalStock: phys, difference };
      };

      if (body.action === "unscan") {
        const pidU = String(body.productId || "");
        if (!lineOf(pidU)) return NextResponse.json({ success: false, error: "Product not in this audit." }, { status: 404 });
        const res = await InventoryAudit.updateOne(
          { _id: body.auditId, status: "In Progress" },
          { $pull: { "items.$[it].scans": { code } } },
          { arrayFilters: [{ "it.productId": pidU }] }
        );
        if (!res.modifiedCount) return NextResponse.json({ success: false, error: "That scan is not on this product." }, { status: 404 });
        return NextResponse.json({ success: true, data: await saveLine(pidU) });
      }

      const place = String(body.place || "");
      if (!isScanPlace(place, audit.kind)) {
        return NextResponse.json({ success: false, error: audit.kind === "mobile" ? "Choose where you are scanning (Display or Drawer)." : "Choose where you are scanning (Display, Godam, Taramandal or GIDA)." }, { status: 400 });
      }
      const already = audit.items.find((i: any) => (i.scans || []).some((x: any) => alikeKey(x.code) === alikeKey(code)));
      if (already) return NextResponse.json({ success: false, error: alreadyText(code, already), already: true, code, productId: String(already.productId) }, { status: 409 });

      // Which product: a saved serial number, else a serial written on a purchase bill, else the product picked.
      const serial: any = await SerialNumber.findOne({ serialNumber: { $regex: alikePattern(code) } }).lean();
      let fromPurchase = "";
      if (!serial && !body.productId) {
        const entry: any = await PurchaseEntry.findOne({ "items.serialNumbers": { $regex: alikePattern(code) } })
          .select("billNo items.itemId items.serialNumbers")
          .lean();
        const hit = (entry?.items || []).find((it: any) => (it.serialNumbers || []).some((sn: any) => alikeKey(scanKey(sn)) === alikeKey(code)));
        if (hit?.itemId) fromPurchase = String(hit.itemId);
      }
      if (serial && serial.status === "SOLD") {
        return NextResponse.json({ success: false, error: `${code} was sold${serial.invoiceNumber ? ` on bill ${serial.invoiceNumber}` : ""}. It is not counted.` }, { status: 409 });
      }
      if (!serial && /^\d{15}$/.test(code)) {
        const sold: any = await Invoice.findOne({ "items.imei": { $regex: code }, status: { $ne: "cancelled" }, type: { $nin: ["proforma", "credit-note", "sales-order"] } }).select("invoiceNumber").lean();
        if (sold) return NextResponse.json({ success: false, error: `IMEI ${code} was sold on bill ${sold.invoiceNumber}. It is not counted.` }, { status: 409 });
      }
      const pid = serial ? String(serial.itemId) : fromPurchase || String(body.productId || "");
      // A code not saved anywhere must look like a whole serial / IMEI before it is saved: half a code ("041913") would
      // later match the wrong piece (owner, 2026-11-22).
      if (!serial && !fromPurchase && code.length < 8) {
        return NextResponse.json({ success: false, error: `${code} is too short for a serial number. Scan the full IMEI / serial number barcode.` }, { status: 400 });
      }
      if (!pid) return NextResponse.json({ success: true, needsProduct: true, code });
      const line = lineOf(pid);
      if (!line) {
        return NextResponse.json({ success: false, error: serial ? `${code} belongs to ${serial.itemName}, which is not in this audit.` : "That product is not in this audit." }, { status: 404 });
      }
      // A new code: saved as this product's serial number, so it is known next time (and can be picked at billing).
      if (!serial) {
        const item: any = await Item.findById(pid).select("name vpCode code").lean();
        await SerialNumber.create({
          serialNumber: code,
          itemId: pid,
          vpCode: item?.vpCode || item?.code || "-",
          itemName: item?.name || line.productName || "",
          status: "AVAILABLE",
          history: [{ action: "AUDIT_SCAN", date: new Date(), performedBy: actor.name, details: `Saved from the stock audit of ${audit.auditDate}` }],
        }).catch(() => {});
      }
      // One atomic push, only while no line of this audit has the code yet.
      const pushed = await InventoryAudit.updateOne(
        { _id: body.auditId, status: "In Progress", "items.scans.code": { $ne: code } },
        { $push: { "items.$[it].scans": { code, place, at: new Date(), by: actor.name, ...(body.manual ? { manual: true } : {}) } } },
        { arrayFilters: [{ "it.productId": pid }] }
      );
      if (!pushed.modifiedCount) {
        const fresh: any = await InventoryAudit.findById(body.auditId).select("items.productName items.scans").lean();
        const who = (fresh?.items || []).find((i: any) => (i.scans || []).some((x: any) => alikeKey(x.code) === alikeKey(code)));
        return NextResponse.json({ success: false, error: who ? alreadyText(code, who) : `${code} is already counted today.`, already: true, code, productId: who ? String(who.productId) : "" }, { status: 409 });
      }
      return NextResponse.json({ success: true, data: await saveLine(pid), savedNew: !serial });
    }

    // A scan counted under the wrong model (owner, 2026-11-25: an IMEI saved as Aurora Green in an earlier audit was
    // really the Starlight Red phone): the scan moves to the right product's line and the saved serial number is put
    // under that product, so the next audit and billing pick the right model. Not for a phone already sold.
    // Also on a finished audit (owner, 2026-11-26: corrected once, right from then on): both lines are counted again and
    // the audit's totals and status (Completed / Discrepancy Found) follow.
    if (body.action === "move") {
      if (!mongoose.isValidObjectId(body.auditId)) return NextResponse.json({ success: false, error: "Bad audit id" }, { status: 400 });
      const audit: any = await InventoryAudit.findById(body.auditId).select("status kind auditDate items.productId items.productName items.scans items.locations items.expectedStock").lean();
      if (!audit) return NextResponse.json({ success: false, error: "Audit not found" }, { status: 404 });
      if (!isScanAudit(audit.kind)) return NextResponse.json({ success: false, error: "Only a scanned audit's model can be changed." }, { status: 400 });
      const running = audit.status === "In Progress";
      const same = { _id: body.auditId, status: audit.status };
      const code = String(body.code || "").trim();
      const fromPid = String(body.fromProductId || "");
      const toPid = String(body.toProductId || "");
      if (!code || !fromPid || !toPid) return NextResponse.json({ success: false, error: "Choose the right product." }, { status: 400 });
      if (fromPid === toPid) return NextResponse.json({ success: false, error: "That is the same product." }, { status: 400 });
      const from = audit.items.find((i: any) => String(i.productId) === fromPid);
      const to = audit.items.find((i: any) => String(i.productId) === toPid);
      if (!from || !to) return NextResponse.json({ success: false, error: "That product is not in this audit." }, { status: 404 });
      const scan = (from.scans || []).find((x: any) => x.code === code);
      if (!scan) return NextResponse.json({ success: false, error: "That scan is not on this product." }, { status: 404 });
      const serial: any = await SerialNumber.findOne({ serialNumber: code }).lean();
      if (serial && serial.status === "SOLD") {
        return NextResponse.json({ success: false, error: `${code} was sold${serial.invoiceNumber ? ` on bill ${serial.invoiceNumber}` : ""}; its model cannot be changed here.` }, { status: 409 });
      }
      const pulled = await InventoryAudit.updateOne(
        same,
        { $pull: { "items.$[it].scans": { code } } },
        { arrayFilters: [{ "it.productId": fromPid }] }
      );
      if (!pulled.modifiedCount) return NextResponse.json({ success: false, error: "That scan is not on this product." }, { status: 404 });
      const { _id: _ignore, ...kept } = scan;
      await InventoryAudit.updateOne(
        same,
        { $push: { "items.$[it].scans": { ...kept, movedBy: actor.name, movedAt: new Date(), movedFrom: from.productName } } },
        { arrayFilters: [{ "it.productId": toPid }] }
      );
      // Both lines' counts again from their scans.
      const fresh: any = await InventoryAudit.findById(body.auditId).select("items").lean();
      const now = new Date();
      const lines: any[] = [];
      for (const pid of [fromPid, toPid]) {
        const line = (fresh?.items || []).find((i: any) => String(i.productId) === pid);
        if (!line) continue;
        const loc = scanLocations(line.scans, Number(line.locations?.notBilled) || 0, audit.kind);
        const phys = locationTotal(loc);
        const difference = phys - (Number(line.expectedStock) || 0);
        await InventoryAudit.updateOne(
          same,
          { $set: { "items.$[it].locations": loc, "items.$[it].physicalStock": phys, "items.$[it].difference": difference, "items.$[it].counted": true, "items.$[it].countedBy": actor.name, "items.$[it].countedAt": now } },
          { arrayFilters: [{ "it.productId": pid }] }
        );
        if (!running) {
          const it = fresh.items.find((x: any) => String(x.productId) === pid);
          if (it) Object.assign(it, { physicalStock: phys, difference });
        }
        lines.push({ productId: pid, productName: line.productName, expectedStock: Number(line.expectedStock) || 0, scans: line.scans || [], locations: loc, physicalStock: phys, difference });
      }
      // A finished audit: its totals and status again from every line.
      if (!running && fresh) {
        const expected = fresh.items.reduce((t: number, i: any) => t + (Number(i.expectedStock) || 0), 0);
        const physical = fresh.items.reduce((t: number, i: any) => t + (Number(i.physicalStock) || 0), 0);
        const mismatch = fresh.items.some((i: any) => (Number(i.difference) || 0) !== 0);
        await InventoryAudit.updateOne(same, { $set: { totalExpected: expected, totalPhysical: physical, totalDiscrepancy: physical - expected, status: mismatch ? "Discrepancy Found" : "Completed" } });
      }
      // The saved serial number now belongs to the right product.
      const item: any = await Item.findById(toPid).select("name vpCode code").lean();
      const details = `Model changed in the stock audit of ${audit.auditDate || ""}: ${from.productName} → ${to.productName}`;
      if (serial) {
        await SerialNumber.updateOne(
          { _id: serial._id },
          { $set: { itemId: toPid, itemName: item?.name || to.productName, vpCode: item?.vpCode || item?.code || serial.vpCode || "-" }, $push: { history: { action: "MODEL_CHANGE", date: now, performedBy: actor.name, details } } }
        );
      } else {
        await SerialNumber.create({
          serialNumber: code,
          itemId: toPid,
          vpCode: item?.vpCode || item?.code || "-",
          itemName: item?.name || to.productName,
          status: "AVAILABLE",
          history: [{ action: "MODEL_CHANGE", date: now, performedBy: actor.name, details }],
        }).catch(() => {});
      }
      await AuditLog.create({
        action: "audit.scan.move",
        entityType: "InventoryAudit",
        entityRef: code,
        entityId: String(body.auditId),
        reason: `${code}: ${from.productName} → ${to.productName}`,
        performedBy: actor.name,
        performedByUserId: actor.id,
        performedByRole: actor.role,
        pinVerified: false,
        metadata: { code, fromProductId: fromPid, toProductId: toPid },
      }).catch(() => {});
      return NextResponse.json({ success: true, data: lines });
    }

    // Live save: counts are written as they are entered, stamped with who and when.
    if (body.action === "count") {
      if (!mongoose.isValidObjectId(body.auditId)) return NextResponse.json({ success: false, error: "Bad audit id" }, { status: 400 });
      const counts: any[] = Array.isArray(body.counts) ? body.counts : [];
      if (!counts.length) return NextResponse.json({ success: false, error: "Nothing to save." }, { status: 400 });
      const audit: any = await InventoryAudit.findById(body.auditId).select("status kind items.productId items.expectedStock items.scans").lean();
      if (!audit) return NextResponse.json({ success: false, error: "Audit not found" }, { status: 404 });
      if (audit.status !== "In Progress") {
        return NextResponse.json({ success: false, error: "This audit is already finalised." }, { status: 409 });
      }
      const expectedBy = new Map<string, number>(audit.items.map((i: any) => [i.productId, i.expectedStock]));
      const now = new Date();
      const ops: any[] = [];
      for (const c of counts) {
        const pid = String(c.productId || "");
        // A location-wise count (Display, Godam, ...): the physical count is their sum.
        let locations = c.locations !== undefined ? cleanLocations(c.locations) : null;
        if (c.locations !== undefined && !locations) continue;
        // Mobile / Electronic audit: the places come from the scans; only Not Billed is typed.
        if (isScanAudit(audit.kind)) {
          const line = (audit.items || []).find((i: any) => String(i.productId) === pid);
          locations = scanLocations(line?.scans, Number(locations?.notBilled) || 0, audit.kind) as any;
        }
        const phys = locations ? locationTotal(locations) : Number(c.physicalStock);
        if (!expectedBy.has(pid) || !Number.isFinite(phys) || phys < 0 || !Number.isInteger(phys)) continue;
        const condition = ["Good", "Damaged", "Missing", "Other"].includes(c.condition) ? c.condition : "Good";
        ops.push({
          updateOne: {
            filter: { _id: body.auditId, status: "In Progress" },
            update: {
              $set: {
                "items.$[it].physicalStock": phys,
                "items.$[it].difference": phys - (expectedBy.get(pid) || 0),
                "items.$[it].condition": condition,
                "items.$[it].remarks": String(c.remarks || "").slice(0, 300),
                "items.$[it].counted": true,
                "items.$[it].countedBy": actor.name,
                "items.$[it].countedAt": now,
                ...(locations ? { "items.$[it].locations": locations } : {}),
              },
            },
            arrayFilters: [{ "it.productId": pid }],
          },
        });
      }
      if (!ops.length) return NextResponse.json({ success: false, error: "No valid counts to save." }, { status: 400 });
      await InventoryAudit.bulkWrite(ops);
      const fresh: any = await InventoryAudit.findById(body.auditId).select("items.counted").lean();
      return NextResponse.json({ success: true, saved: ops.length, ...progress(fresh) });
    }

    // Close the audit once every product has a count.
    if (body.action === "finalize") {
      if (!mongoose.isValidObjectId(body.auditId)) return NextResponse.json({ success: false, error: "Bad audit id" }, { status: 400 });
      const audit: any = await InventoryAudit.findById(body.auditId);
      if (!audit) return NextResponse.json({ success: false, error: "Audit not found" }, { status: 404 });
      if (audit.status !== "In Progress") return NextResponse.json({ success: false, error: "This audit is already finalised." }, { status: 409 });
      // A product with no stock in the system (sold out) needs no count: it is closed as "sold" (0, no difference).
      // Mobile / Electronic audit (counted by scanning): a product with nothing scanned counts as 0.
      const now = new Date();
      for (const i of audit.items as any[]) {
        if (i.counted) continue;
        if ((Number(i.expectedStock) || 0) <= 0) {
          Object.assign(i, { physicalStock: 0, difference: 0, counted: true, countedBy: "Sold (no stock)", countedAt: now });
        } else if (isScanAudit(audit.kind)) {
          Object.assign(i, { physicalStock: 0, difference: -(Number(i.expectedStock) || 0), counted: true, countedBy: "Not scanned", countedAt: now });
        }
      }
      audit.markModified("items");
      const left = audit.items.filter((i: any) => !i.counted).length;
      if (left > 0) {
        return NextResponse.json({ success: false, error: `${left} product${left === 1 ? " is" : "s are"} not counted yet.` }, { status: 400 });
      }
      const expected = audit.items.reduce((s: number, i: any) => s + (Number(i.expectedStock) || 0), 0);
      const physical = audit.items.reduce((s: number, i: any) => s + (Number(i.physicalStock) || 0), 0);
      const mismatch = audit.items.some((i: any) => (Number(i.difference) || 0) !== 0);
      audit.totalExpected = expected;
      audit.totalPhysical = physical;
      audit.totalDiscrepancy = physical - expected;
      audit.status = mismatch ? "Discrepancy Found" : "Completed";
      audit.completedBy = actor.name;
      audit.completedAt = new Date();
      audit.completionTime = new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" });
      audit.notes = String(body.notes || "").slice(0, 500);
      await audit.save();
      return NextResponse.json({ success: true, data: summary(audit.toObject()) });
    }

    return NextResponse.json({ success: false, error: "Unknown action." }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }
}

/** Admin only: give (or take back) the Live Audit for one employee. */
export async function PUT(req: Request) {
  try {
    const body = await req.json();
    await connectToDatabase();
    const actor = await getActor();
    if (!actor) return NextResponse.json({ success: false, error: "You must be signed in." }, { status: 401 });
    if (!isAdmin(actor)) return NextResponse.json({ success: false, error: "Only the Admin can manage audit access." }, { status: 403 });
    if (!mongoose.isValidObjectId(body.userId)) return NextResponse.json({ success: false, error: "Bad user id" }, { status: 400 });
    const u: any = await User.findByIdAndUpdate(body.userId, { $set: { liveAuditAccess: !!body.allowed } }, { new: true }).select("name liveAuditAccess").lean();
    if (!u) return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    return NextResponse.json({ success: true, data: { _id: String(u._id), name: u.name, granted: u.liveAuditAccess === true } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
