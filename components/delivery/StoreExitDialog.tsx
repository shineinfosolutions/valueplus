"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CameraCapture } from "@/components/shared/CameraCapture";
import { BarcodeScanner } from "@/components/shared/BarcodeScanner";
import { checkSerialOnBill } from "@/lib/delivery-serial";
import { openWhatsApp } from "@/lib/whatsapp-open";
import { useSession } from "next-auth/react";
import { DeliveryShareDialog, type DeliveryShare } from "@/components/delivery/DeliveryShareDialog";
import { amountStatusText, type DueApproval } from "@/lib/store-exit-due";

/** The three product photos after the serial barcode scan. */
const SIDES = ["Front", "Back", "Side"] as const;

export interface StoreExitBill {
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  bajaj?: boolean;
  /** "pending_handover" for an Immediate Handover bill: finishing it marks it Delivered at the counter. */
  deliveryStatus?: string;
  products: { lineIndex: number; itemName: string; quantity: number; serialNumber: string }[];
  /** The delivery charge as billed (who pays, and the amount when the customer pays). */
  billedDelivery?: { paidBy: "us" | "customer"; charge: number };
  /** Where the goods go (the bill's delivery address, else the customer's). */
  deliveryAddress?: string;
  /** Bill date (the selling date in the WhatsApp message). */
  date?: string;
  /** Money the customer still owes, and the Admin's approval to let the goods leave anyway. */
  due?: number;
  dueApproval?: DueApproval | null;
  storeExit: null | {
    lines: { lineIndex: number; serial: string; serialMatched: boolean; handedOverAt?: string | null; handedOverBy?: string }[];
  };
}

/**
 * Taking a bill's goods out of the store. First every product's serial barcode / QR code is scanned (each scan's photo is
 * that product's first photo), then each product's front, back and side photos are taken (owner, 2026-11-20). When all products are done: the customer takes them himself, or they go for
 * delivery (driver + vehicle; the customer gets the same OTP message as from the Order Dispatch screen).
 *
 * An Immediate Handover bill can be handed over in parts: only the products the customer takes now are checked and
 * handed over; the rest stay on the handover list until they are handed over later.
 */
export function StoreExitDialog({
  bill,
  onClose,
  onChanged,
  initialScan,
}: {
  bill: StoreExitBill | null;
  onClose: () => void;
  onChanged: () => void;
  /** A serial already scanned (the Scan quick action): that product opens with its scan done, ready for the photos. */
  initialScan?: { lineIndex: number; code: string; photo: File } | null;
}) {
  const [doneLines, setDoneLines] = useState<Record<number, string>>({});
  // Step 1: the scans of this sitting (product → its serial barcode and the scan's photo), photos not taken yet.
  const [scans, setScans] = useState<Record<number, { code: string; photo: File }>>({});
  // Step 2: the product whose front, back and side photos are being taken.
  const [photoLine, setPhotoLine] = useState<number | null>(null);
  const [shots, setShots] = useState<File[]>([]);
  // Immediate Handover in parts: the customer takes only the products scanned so far.
  const [onlyScanned, setOnlyScanned] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<"self" | "delivery" | "handover" | "selfpart" | "">("");
  const [takenByName, setTakenByName] = useState("");
  const [takenByPhone, setTakenByPhone] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [vehicleNo, setVehicleNo] = useState("");
  // Who pays the delivery, asked again here (owner, 2026-11-21); "us": what we pay the driver.
  const [paidBy, setPaidBy] = useState<"us" | "customer">("us");
  const [deliveryCost, setDeliveryCost] = useState("");
  // A new delivery address, typed at Send for delivery / a handover our driver takes (owner, 2026-11-21).
  const [addrEditing, setAddrEditing] = useState(false);
  const [addrStreet, setAddrStreet] = useState("");
  const [addrCity, setAddrCity] = useState("");
  const [addrPin, setAddrPin] = useState("");
  const [finishing, setFinishing] = useState(false);
  // The front / back / side photos saved for each product in this sitting, and the WhatsApp share offered after the goods are handed over.
  const [lineFiles, setLineFiles] = useState<Record<number, File[]>>({});
  const [share, setShare] = useState<DeliveryShare | null>(null);
  const { data: session } = useSession();
  // The store's delivery boys, to choose from (the same list the dispatch screen offers).
  const [drivers, setDrivers] = useState<any[]>([]);
  useEffect(() => {
    fetch("/api/delivery/drivers").then((r) => r.json()).then((j) => { if (j.success) setDrivers(j.data || []); }).catch(() => {});
  }, []);

  const billNo = bill?.invoiceNumber || "";
  // Money due on the bill (owner, 2026-11-22): nothing is scanned until the Admin approves; checked every 5 seconds
  // while the Admin is deciding.
  const [approval, setApproval] = useState<DueApproval | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => setApproval(bill?.dueApproval || null), [billNo]); // eslint-disable-line react-hooks/exhaustive-deps
  const due = Number(bill?.due) || 0;
  const dueLocked = due > 0 && !(approval?.status === "approved" && (Number(approval.amount) || 0) >= due - 0.5);
  useEffect(() => {
    if (!billNo || !dueLocked || approval?.status !== "pending") return;
    const t = setInterval(async () => {
      const json = await (await fetch(`/api/delivery/store-exit?dueOf=${encodeURIComponent(billNo)}`)).json().catch(() => null);
      if (json?.success && json.data?.dueApproval) setApproval(json.data.dueApproval);
    }, 5000);
    return () => clearInterval(t);
  }, [billNo, dueLocked, approval?.status]);
  const askAdmin = async () => {
    setAsking(true);
    try {
      const json = await (
        await fetch("/api/delivery/store-exit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "due-request", invoiceNumber: billNo }) })
      ).json();
      if (!json.success) return toast.error(json.error || "Could not ask the Admin.");
      setApproval(json.data?.dueApproval || null);
      toast.success("The Admin has been asked. This screen opens by itself once approved.");
    } finally {
      setAsking(false);
    }
  };
  // The group photo of all the products leaving now (one per sitting), and each product's barcode scan photo.
  const [groupPhoto, setGroupPhoto] = useState<File | null>(null);
  const [groupCamOpen, setGroupCamOpen] = useState(false);
  const [groupSaving, setGroupSaving] = useState(false);
  const [scanFiles, setScanFiles] = useState<Record<number, File>>({});
  useEffect(() => {
    setGroupPhoto(null);
    setScanFiles({});
  }, [billNo]);
  const saveGroupPhoto = async (file: File) => {
    setGroupCamOpen(false);
    setGroupSaving(true);
    try {
      const form = new FormData();
      form.append("group", "1");
      form.append("invoiceNumber", billNo);
      form.append("file", file);
      const json = await (await fetch("/api/delivery/store-exit", { method: "POST", body: form })).json();
      if (!json.success) return toast.error(json.error || "Could not save the group photo.");
      setGroupPhoto(file);
      toast.success("✓ Group photo saved.");
    } catch {
      toast.error("Could not save the group photo. Check the connection.");
    } finally {
      setGroupSaving(false);
    }
  };
  const isHandover = bill?.deliveryStatus === "pending_handover";
  useEffect(() => {
    if (!bill) return;
    const done: Record<number, string> = {};
    for (const l of bill.storeExit?.lines || []) done[l.lineIndex] = l.serial;
    setDoneLines(done);
    setScans(initialScan ? { [initialScan.lineIndex]: { code: initialScan.code, photo: initialScan.photo } } : {});
    setPhotoLine(null);
    setShots([]);
    setOnlyScanned(false);
    setMode(bill.deliveryStatus === "pending_handover" ? "handover" : "");
    setTakenByName(bill.customerName || "");
    setTakenByPhone(String(bill.customerPhone || "").replace(/\D/g, "").slice(-10));
    setDriverName("");
    setDriverPhone("");
    setVehicleNo("");
    setPaidBy(bill.billedDelivery?.paidBy || "us");
    setDeliveryCost("");
    setAddrEditing(false);
    setAddrStreet("");
    setAddrCity("");
    setAddrPin("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billNo]);

  // Immediate Handover in parts: products already handed over earlier (who, when), and the checked ones not yet given.
  const handedLines = useMemo(() => {
    const m: Record<number, { at: string | null; by: string }> = {};
    for (const l of bill?.storeExit?.lines || []) if (l.handedOverAt) m[l.lineIndex] = { at: l.handedOverAt || null, by: l.handedOverBy || "" };
    return m;
  }, [bill]);
  const products = bill?.products || [];
  // Products still to check in this sitting (not checked, not handed over), those still to scan, and those scanned.
  const pending = products.filter((p) => doneLines[p.lineIndex] === undefined && !handedLines[p.lineIndex]);
  const toScan = pending.filter((p) => !scans[p.lineIndex]);
  const scannedLines = pending.filter((p) => scans[p.lineIndex]);
  // Step 2 opens once every product is scanned (or, handing over in parts, when the customer takes only the scanned ones).
  const photosOpen = scannedLines.length > 0 && (toScan.length === 0 || onlyScanned);
  const photoProduct = products.find((p) => p.lineIndex === photoLine) || scannedLines[0] || null;
  const readyNow = products.filter((p) => doneLines[p.lineIndex] !== undefined && !handedLines[p.lineIndex]);
  const handedCount = products.filter((p) => handedLines[p.lineIndex]).length;
  const totalCount = products.length;
  const completesBill = readyNow.length > 0 && readyNow.length + handedCount === totalCount;
  const allDone = !!bill && products.length > 0 && products.every((p) => doneLines[p.lineIndex] !== undefined);
  const shotUrls = useMemo(() => shots.map((f) => URL.createObjectURL(f)), [shots]);

  const matches = (code: string, p: { serialNumber: string }) => checkSerialOnBill(code, [{ serialNumber: p.serialNumber }]);
  const hasSerial = (p: { serialNumber: string }) => !!String(p.serialNumber || "").trim();

  // A scan is matched to the product of this bill that carries that serial; a product with no serial on the bill takes
  // the scan when no product's serial matches. The camera opens again for the next product.
  const onScanned = (code: string, photo: File) => {
    setScannerOpen(false);
    const line = toScan.find((p) => hasSerial(p) && matches(code, p).matched);
    const again = products.find((p) => hasSerial(p) && matches(code, p).matched && (scans[p.lineIndex] || doneLines[p.lineIndex] !== undefined));
    let target = line;
    if (!target && again) {
      toast.error(`${code} is already scanned (${again.itemName}). Scan the next product.`);
      if (toScan.length > 0) setTimeout(() => setScannerOpen(true), 900);
      return;
    }
    if (!target) target = toScan.find((p) => !hasSerial(p));
    if (!target) {
      toast.error(`The scanned serial (${code}) is not on this bill. Scan the product that was sold.`);
      return;
    }
    setScans((s) => ({ ...s, [target!.lineIndex]: { code, photo } }));
    const left = toScan.length - 1;
    toast.success(hasSerial(target) ? `✓ ${target.itemName}: serial matches.${left > 0 ? ` ${left} more to scan.` : " All scanned: now the photos."}` : `Scanned for ${target.itemName} (no serial on the bill to match).`);
    if (left > 0) setTimeout(() => setScannerOpen(true), 700);
  };

  // A product box also carries the company's EAN / UPC barcode (only digits, 8 or 12-14 long, e.g. 8905191040045),
  // which the camera often reads before the serial number barcode. When the products left carry serial numbers, such a
  // code that is none of them is skipped and the scanner keeps looking for the serial barcode.
  const acceptScan = (code: string): true | string => {
    const withSerial = toScan.filter(hasSerial);
    if (withSerial.length > 0 && !withSerial.some((p) => matches(code, p).matched) && /^(\d{8}|\d{12,14})$/.test(code.trim())) {
      return `${code} is the company barcode of the box, not the serial number. Point the camera at the serial number (S/N) barcode on the sticker.`;
    }
    return true;
  };

  const saveLine = async (lineIndex: number, all: File[]) => {
    const p = products.find((x) => x.lineIndex === lineIndex);
    const sc = scans[lineIndex];
    if (!bill || !p || !sc) return;
    setSaving(true);
    try {
      const form = new FormData();
      form.append("invoiceNumber", bill.invoiceNumber);
      form.append("lineIndex", String(lineIndex));
      form.append("serial", sc.code);
      form.append("file", sc.photo);
      for (const f of all) form.append("file", f);
      const res = await (await fetch("/api/delivery/store-exit", { method: "POST", body: form })).json();
      if (!res.success) {
        toast.error(res.error || "Could not save the photos.");
        return;
      }
      setDoneLines((d) => ({ ...d, [lineIndex]: sc.code }));
      setLineFiles((m) => ({ ...m, [lineIndex]: all }));
      setScanFiles((m) => ({ ...m, [lineIndex]: sc.photo }));
      setScans((s) => {
        const n = { ...s };
        delete n[lineIndex];
        return n;
      });
      setShots([]);
      // The next scanned product's photos follow straight away.
      const next = scannedLines.find((x) => x.lineIndex !== lineIndex);
      setPhotoLine(next ? next.lineIndex : null);
      if (next) setTimeout(() => setCameraOpen(true), 500);
      onChanged();
      toast.success(`✓ ${p.itemName} checked.`);
    } catch {
      toast.error("Could not save the photos. Check the connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const onPhoto = (file: File) => {
    setCameraOpen(false);
    if (!photoProduct) return;
    const next = [...shots, file];
    setShots(next);
    if (next.length === SIDES.length) void saveLine(photoProduct.lineIndex, next);
    else setTimeout(() => setCameraOpen(true), 400);
  };

  const redo = (lineIndex: number) => {
    setDoneLines((d) => {
      const n = { ...d };
      delete n[lineIndex];
      return n;
    });
    setOnlyScanned(false);
  };
  const unscan = (lineIndex: number) => {
    setScans((s) => {
      const n = { ...s };
      delete n[lineIndex];
      return n;
    });
    if (photoLine === lineIndex) setShots([]);
  };

  // `as`: the way the goods leave when a button finishes directly ("Customer took these now").
  const finish = async (as?: "selfpart") => {
    const m = as || mode;
    if (!bill || !m) return;
    setFinishing(true);
    try {
      const res = await (
        await fetch("/api/delivery/store-exit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "finish",
            invoiceNumber: bill.invoiceNumber,
            mode: m,
            takenByName,
            takenByPhone,
            driverName,
            driverPhone,
            vehicleNo,
            ...(m === "handover" || m === "delivery" ? { deliveryPaidBy: paidBy, deliveryCost: paidBy === "us" ? Number(deliveryCost) || 0 : 0 } : {}),
            ...(addrEditing && (m === "delivery" || (m === "handover" && paidBy === "us")) ? { newAddress: { street: addrStreet, city: addrCity, pin: addrPin } } : {}),
          }),
        })
      ).json();
      if (!res.success) {
        toast.error(res.error || "Could not finish.");
        return;
      }
      // The goods have left: the photos (barcode scans, group photo, each product's front photo) + message for the
      // shop's WhatsApp group (owner, 2026-11-22).
      {
        const given = m === "handover" || m === "selfpart" || m === "self" ? readyNow : bill.products.filter((p) => !handedLines[p.lineIndex]);
        setShare({
          invoiceNumber: bill.invoiceNumber,
          customerName: bill.customerName,
          customerPhone: bill.customerPhone,
          products: given.map((p) => (p.quantity > 1 ? `${p.itemName} x${p.quantity}` : p.itemName)),
          at: new Date(),
          by: String(session?.user?.name || "Staff"),
          how: m === "handover" ? "Immediate handover" : m === "self" || m === "selfpart" ? `Taken by ${takenByName || "the customer"}` : "Out for delivery",
          status: m === "delivery" ? "Out for delivery" : "Delivered",
          sellingDate: bill.date || "",
          amountStatus: amountStatusText(due, approval),
          files: [
            ...given.map((p) => scanFiles[p.lineIndex]).filter(Boolean),
            ...(groupPhoto ? [groupPhoto] : []),
            ...given.map((p) => (lineFiles[p.lineIndex] || [])[0]).filter(Boolean),
          ] as File[],
        });
      }
      if (m === "handover") {
        const left = Number(res.data?.remaining) || 0;
        if (left > 0) {
          toast.success(`✅ ${res.data?.handedNow || readyNow.length} product(s) handed over. ${left} still to hand over; the bill stays on the Immediate Handover list.`);
        } else {
          toast.success(`✅ ${bill.invoiceNumber} handed over and marked Delivered.`);
        }
      } else if (m === "selfpart") {
        const left = Number(res.data?.remaining) || 0;
        toast.success(left > 0 ? `✅ ${res.data?.handedNow || readyNow.length} product(s) taken by the customer. ${left} still to deliver; the bill stays on Scheduled Delivery.` : `✅ ${bill.invoiceNumber}: every product taken, marked Delivered.`);
      } else if (m === "self") {
        toast.success("✅ Marked as taken by the customer in person.");
      } else {
        toast.success("🚚 Out for delivery.");
        // The same message the Order Dispatch screen sends: driver, vehicle, OTP and the tracking link.
        const d = res.data;
        const trackUrl = `${window.location.origin}/track/${bill.invoiceNumber}`;
        const msg = `🚚 *VALUE PLUS - Out For Delivery Notification*\n\nHello *${bill.customerName}*,\nYour Value Plus order *#${bill.invoiceNumber}* is out for delivery.\n\n👤 *Driver*: ${d.driverName}\n📞 *Driver Mobile*: ${d.driverPhone}\n🚗 *Vehicle No*: ${d.vehicleNo}\n\n🔑 *Delivery OTP*: *${d.otp}*\n*(Share it with the delivery person only after you have inspected the goods)*\n\n🌐 *Track Live Status*:\n${trackUrl}\n\n— *VALUE PLUS* (रिश्ता विश्वास का)`;
        openWhatsApp(bill.customerPhone, msg);
      }
      onChanged();
      onClose();
    } catch {
      toast.error("Could not finish. Check the connection and try again.");
    } finally {
      setFinishing(false);
    }
  };

  // The delivery boy list (the same as the dispatch screen).
  const driverPicker =
    drivers.length > 0 ? (
      <select
        aria-label="Choose a delivery boy"
        value={drivers.find((d: any) => d.name === driverName)?.id || ""}
        onChange={(e) => {
          const d = drivers.find((x: any) => x.id === e.target.value);
          if (!d) return;
          setDriverName(d.name);
          setDriverPhone(String(d.phone || "").replace(/\D/g, "").slice(-10));
          if (d.vehicleNumber) setVehicleNo(String(d.vehicleNumber).toUpperCase());
        }}
        className="mb-1 h-9 w-full rounded-md border border-slate-300 bg-slate-50 px-2 text-xs font-semibold"
      >
        <option value="">Choose a delivery boy</option>
        {drivers.map((d: any) => (
          <option key={d.id} value={d.id}>{d.name}{d.vehicleNumber ? ` · ${d.vehicleNumber}` : ""}</option>
        ))}
      </select>
    ) : null;
  const billed = bill?.billedDelivery || { paidBy: "us" as const, charge: 0 };
  // "Paid by us" needs the driver and our charge before the goods can leave.
  const chargeMissing = paidBy === "us" && (!driverName.trim() || !(Number(deliveryCost) > 0));
  const chargeBlock = (withDriver: boolean) => (
    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
      <p className="text-xs font-black text-slate-800">Delivery charge *</p>
      <div className="grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-0.5" role="radiogroup" aria-label="Who pays the delivery">
        {([["customer", "Paid by customer"], ["us", "Paid by us"]] as const).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={paidBy === v}
            onClick={() => setPaidBy(v)}
            className={`h-8 rounded text-[11px] font-bold ${paidBy === v ? "border border-slate-300 bg-white text-[#30539C] shadow-sm" : "text-slate-500"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {paidBy === "customer" ? (
        <p className="text-[11px] font-semibold text-slate-700">
          {billed.paidBy === "customer" && billed.charge > 0 ? `₹${billed.charge.toLocaleString("en-IN")} on bill ${billNo} (charged to the customer).` : "No delivery charge on the bill."}
        </p>
      ) : (
        <div className="space-y-1.5">
          {billed.paidBy === "customer" && billed.charge > 0 && (
            <p className="rounded bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">
              The customer was charged ₹{billed.charge.toLocaleString("en-IN")} on the bill; it stays on the bill.
            </p>
          )}
          {withDriver && (
            <div>
              <Label className="text-xs">Driver *</Label>
              {driverPicker}
              <Input value={driverName} placeholder="or type the name" onChange={(e) => setDriverName(e.target.value)} />
            </div>
          )}
          <div>
            <Label className="text-xs">Delivery charge we pay the driver (₹) *</Label>
            <Input type="number" min="0" inputMode="decimal" value={deliveryCost} onChange={(e) => setDeliveryCost(e.target.value)} className={Number(deliveryCost) > 0 ? "" : "border-rose-300"} />
          </div>
        </div>
      )}
    </div>
  );

  // The delivery address, with "Change address" (only the bill's delivery address changes, not the customer's own).
  const addrBad = addrEditing && (addrStreet.trim().length < 5 || (addrPin.replace(/\D/g, "") !== "" && addrPin.replace(/\D/g, "").length !== 6));
  const addressBlock = (
    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-black text-slate-800">Delivery address</p>
          <p className="text-[11px] text-slate-600 break-words">{bill?.deliveryAddress || "No address on the bill."}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 shrink-0 text-xs"
          onClick={() => {
            if (!addrEditing) {
              setAddrStreet(bill?.deliveryAddress || "");
              setAddrCity("");
              setAddrPin("");
            }
            setAddrEditing(!addrEditing);
          }}
        >
          {addrEditing ? "Keep old address" : "Change address"}
        </Button>
      </div>
      {addrEditing && (
        <div className="space-y-1.5">
          <div>
            <Label className="text-xs">New address (house, street, area) *</Label>
            <Input value={addrStreet} onChange={(e) => setAddrStreet(e.target.value)} className={addrStreet.trim().length < 5 ? "border-rose-300" : ""} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="text-xs">City</Label>
              <Input value={addrCity} onChange={(e) => setAddrCity(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">PIN code</Label>
              <Input value={addrPin} inputMode="numeric" maxLength={6} onChange={(e) => setAddrPin(e.target.value.replace(/\D/g, ""))} />
            </div>
          </div>
          <p className="text-[10px] text-slate-500">Saved as this bill&apos;s delivery address when the goods leave. The customer&apos;s own address is not changed.</p>
        </div>
      )}
    </div>
  );

  // Step: one photo of all the products leaving now, together (before the goods are handed over / sent).
  const groupBlock = (
    <div className={`space-y-1.5 rounded-xl border p-2.5 ${groupPhoto ? "border-emerald-300 bg-emerald-50/60" : "border-sky-200 bg-sky-50/50"}`}>
      <p className="text-xs font-black text-slate-800">Group photo * <span className="font-normal text-slate-500">(all the products together)</span></p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant={groupPhoto ? "outline" : "default"} disabled={groupSaving} onClick={() => setGroupCamOpen(true)} className="h-8 text-xs">
          📷 {groupSaving ? "Saving..." : groupPhoto ? "Retake group photo" : "Take group photo"}
        </Button>
        {groupPhoto && <img src={URL.createObjectURL(groupPhoto)} alt="Group photo" className="h-12 w-12 rounded-md border object-cover" />}
      </div>
    </div>
  );

  const cameraTitle = photoProduct && shots.length < SIDES.length ? `${SIDES[shots.length]} photo of ${photoProduct.itemName}` : "Photo";

  return (
    <>
    <Dialog open={!!bill} onOpenChange={(o) => { if (!o && !saving && !finishing) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isHandover ? "Immediate handover" : "Take out of store"} - {billNo}</DialogTitle>
          <DialogDescription>
            {bill?.customerName}. First scan every product's serial barcode / QR code, then take each product's front, back and side photos.
          </DialogDescription>
        </DialogHeader>

        {bill && (
          <div className="space-y-3">
            {/* The products: checked, scanned, or still to scan */}
            <div className="space-y-1.5">
              {products.map((p) => {
                const done = doneLines[p.lineIndex] !== undefined;
                const sc = scans[p.lineIndex];
                const handed = handedLines[p.lineIndex];
                return (
                  <div key={p.lineIndex} className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${done || handed ? "border-emerald-300 bg-emerald-50/60" : sc ? "border-sky-300 bg-sky-50/60" : "border-slate-200 bg-white"}`}>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-800 truncate">{p.itemName} <span className="text-slate-500 font-semibold">x{p.quantity}</span></p>
                      {handed ? (
                        <p className="text-[11px] font-bold text-emerald-800 break-all">
                          ✅ Handed over{handed.at ? ` on ${new Date(handed.at).toLocaleDateString("en-IN")}` : ""}{handed.by ? ` by ${handed.by}` : ""} · <span className="font-mono">{doneLines[p.lineIndex]}</span>
                        </p>
                      ) : done ? (
                        <p className="text-[11px] font-bold text-emerald-700 break-all">✓ Scanned and photographed · <span className="font-mono">{doneLines[p.lineIndex]}</span></p>
                      ) : sc ? (
                        <p className="text-[11px] font-bold text-sky-700 break-all">📦 Scanned · <span className="font-mono">{sc.code}</span> · photos next</p>
                      ) : (
                        <p className="text-[11px] text-slate-500">Not scanned yet{p.serialNumber ? ` · serial ${p.serialNumber}` : ""}</p>
                      )}
                    </div>
                    {done && !handed && (
                      <Button size="sm" variant="outline" disabled={saving} onClick={() => redo(p.lineIndex)}>Redo</Button>
                    )}
                    {sc && !done && (
                      <Button size="sm" variant="ghost" disabled={saving} onClick={() => unscan(p.lineIndex)}>Remove</Button>
                    )}
                  </div>
                );
              })}
              {products.length === 0 && <p className="text-sm text-slate-500">This bill has no product to take out.</p>}
            </div>

            {/* Money due: nothing is scanned until the Admin approves */}
            {dueLocked && (
              <div className="space-y-1.5 rounded-xl border border-rose-300 bg-rose-50 p-3">
                <p className="text-sm font-black text-rose-800">₹{Math.round(due).toLocaleString("en-IN")} is still due on this bill</p>
                {approval?.status === "pending" ? (
                  <p className="text-xs font-semibold text-amber-800">⏳ Waiting for the Admin to approve (asked by {approval.requestedBy || "you"}). This opens by itself once approved.</p>
                ) : approval?.status === "rejected" ? (
                  <p className="text-xs font-semibold text-rose-700">The Admin did not approve{approval.note ? `: ${approval.note}` : ""}. Collect the money, or ask again.</p>
                ) : (
                  <p className="text-xs text-rose-700">The goods can leave only after the Admin approves.</p>
                )}
                {approval?.status !== "pending" && (
                  <Button size="sm" disabled={asking} onClick={askAdmin} className="bg-rose-600 text-white hover:bg-rose-700">
                    {asking ? "Asking..." : approval?.status === "rejected" ? "Ask the Admin again" : "Ask Admin to approve"}
                  </Button>
                )}
              </div>
            )}
            {!dueLocked && due > 0 && (
              <p className="rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800">✓ ₹{Math.round(due).toLocaleString("en-IN")} due: approved by {approval?.decidedBy || "the Admin"}.</p>
            )}

            {/* Step 1: scan every product first */}
            {pending.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-sky-200 bg-sky-50/40 p-3">
                <p className="text-xs font-black text-slate-800">
                  1. Scan every product&apos;s serial barcode / QR code * <span className="font-semibold text-slate-500">({pending.length - toScan.length} of {pending.length} scanned)</span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" disabled={toScan.length === 0 || saving || dueLocked} onClick={() => setScannerOpen(true)}>
                    📦 {toScan.length === 0 ? "All scanned" : scannedLines.length === 0 ? "Scan products" : "Scan next product"}
                  </Button>
                  {scannedLines.length > 0 && toScan.length > 0 && !onlyScanned && (
                    <Button size="sm" variant="outline" onClick={() => setOnlyScanned(true)}>Customer takes only the scanned ones now</Button>
                  )}
                </div>
                {pending.length > 1 && !onlyScanned && (
                  <p className="text-[11px] text-slate-600">
                    {isHandover ? "Customer taking only some products now?" : "Customer taking some products now and the rest later (delivery)?"} Scan just those, then press{" "}
                    <b>Customer takes only the scanned ones now</b>.
                  </p>
                )}
              </div>
            )}

            {/* Step 2: then the front, back and side photos of each scanned product */}
            {pending.length > 0 && (
              <div className={`space-y-1.5 rounded-xl border p-3 ${photosOpen ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200 opacity-60"}`}>
                <p className="text-xs font-black text-slate-800">2. Front, back and side photos *</p>
                {!photosOpen ? (
                  <p className="text-[11px] text-slate-500">Scan every product first.</p>
                ) : (
                  photoProduct && (
                    <>
                      <p className="text-[11px] text-slate-600">
                        <b>{photoProduct.itemName}</b>: {shots.length} of {SIDES.length} taken{shots.length < SIDES.length ? ` - next: ${SIDES[shots.length]}` : ""}
                        {scannedLines.length > 1 ? ` · ${scannedLines.length} products to photograph` : ""}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700"
                          disabled={saving || shots.length >= SIDES.length}
                          onClick={() => {
                            setPhotoLine(photoProduct.lineIndex);
                            setCameraOpen(true);
                          }}
                        >
                          📷 {shots.length < SIDES.length ? `Take ${SIDES[shots.length]} photo` : "Saving..."}
                        </Button>
                        {shots.length > 0 && !saving && <Button size="sm" variant="ghost" onClick={() => setShots([])}>Retake photos</Button>}
                      </div>
                      {shotUrls.length > 0 && (
                        <div className="flex gap-1.5">
                          {shotUrls.map((u, i) => (
                            <img key={i} src={u} alt={SIDES[i]} className="h-16 w-16 rounded-lg border object-cover" />
                          ))}
                        </div>
                      )}
                    </>
                  )
                )}
                {saving && <p className="text-xs font-bold text-[#30539C]">Saving the photos...</p>}
              </div>
            )}

            {/* Step 3 for an Immediate Handover bill: the customer is at the counter, so it is Delivered now. */}
            {isHandover && (
              <div className="space-y-2 border-t pt-3">
                <p className="text-xs font-black text-slate-800">
                  3. Hand the goods to {bill.customerName || "the customer"}{" "}
                  {readyNow.length === 0 && <span className="font-normal text-slate-500">(scan and photograph the products the customer is taking now)</span>}
                </p>
                <p className="text-[11px] text-slate-500">
                  Billed as Immediate Handover. Scan only the products the customer takes now; the rest can be handed over later.
                  {handedCount > 0 ? ` Already handed over: ${handedCount} of ${totalCount}.` : ""}
                </p>
                {readyNow.length > 0 && groupBlock}
                {readyNow.length > 0 && chargeBlock(true)}
                {readyNow.length > 0 && paidBy === "us" && addressBlock}
                <Button className="w-full bg-emerald-600 hover:bg-emerald-700" disabled={readyNow.length === 0 || finishing || chargeMissing || (paidBy === "us" && addrBad) || !groupPhoto || dueLocked} onClick={() => finish()}>
                  {finishing
                    ? "Saving..."
                    : readyNow.length === 0
                    ? "✅ Hand over"
                    : completesBill
                    ? `✅ Hand over ${readyNow.length} product${readyNow.length === 1 ? "" : "s"} - mark Delivered`
                    : `✅ Hand over these ${readyNow.length} product${readyNow.length === 1 ? "" : "s"} (${totalCount - handedCount - readyNow.length} later)`}
                </Button>
              </div>
            )}

            {/* Step 3: how the goods leave */}
            {!isHandover && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-xs font-black text-slate-800">3. How are the goods leaving? {!allDone && <span className="font-normal text-slate-500">(scan and photograph every product first)</span>}</p>
              {allDone && groupBlock}
              {/* Scheduled delivery: the customer takes some products now, the rest stay to be delivered (owner, 2026-11-22). */}
              {!allDone && readyNow.length > 0 && (
                <div className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50/50 p-2.5">
                  <p className="text-xs font-black text-emerald-900">
                    🙋 Customer takes some now: {readyNow.length} now, {totalCount - handedCount - readyNow.length} later
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs">Name of the person taking it *</Label>
                      <Input value={takenByName} onChange={(e) => setTakenByName(e.target.value)} />
                    </div>
                    <div>
                      <Label className="text-xs">Mobile number *</Label>
                      <Input value={takenByPhone} inputMode="numeric" maxLength={10} onChange={(e) => setTakenByPhone(e.target.value.replace(/\D/g, ""))} />
                    </div>
                  </div>
                  {groupBlock}
                  <Button
                    className="w-full bg-emerald-600 hover:bg-emerald-700"
                    disabled={finishing || !groupPhoto || dueLocked || !takenByName.trim() || takenByPhone.replace(/\D/g, "").length !== 10}
                    onClick={() => finish("selfpart")}
                  >
                    {finishing ? "Saving..." : `✅ Customer took these ${readyNow.length} product${readyNow.length === 1 ? "" : "s"}`}
                  </Button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={!allDone} onClick={() => setMode("self")} className={`rounded-xl border p-2.5 text-left text-sm font-bold disabled:opacity-40 ${mode === "self" ? "border-[#30539C] bg-blue-50" : "border-slate-200"}`}>
                  🙋 Customer takes it himself
                </button>
                <button type="button" disabled={!allDone} onClick={() => setMode("delivery")} className={`rounded-xl border p-2.5 text-left text-sm font-bold disabled:opacity-40 ${mode === "delivery" ? "border-[#30539C] bg-blue-50" : "border-slate-200"}`}>
                  🚚 Send for delivery
                </button>
              </div>

              {allDone && mode === "self" && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">Name of the person taking it *</Label>
                    <Input value={takenByName} onChange={(e) => setTakenByName(e.target.value)} />
                  </div>
                  <div>
                    <Label className="text-xs">Mobile number *</Label>
                    <Input value={takenByPhone} inputMode="numeric" maxLength={10} onChange={(e) => setTakenByPhone(e.target.value.replace(/\D/g, ""))} />
                  </div>
                </div>
              )}
              {allDone && mode === "delivery" && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs">Driver name *</Label>
                      {driverPicker}
                      <Input value={driverName} placeholder="or type the name" onChange={(e) => setDriverName(e.target.value)} />
                    </div>
                    <div>
                      <Label className="text-xs">Driver mobile *</Label>
                      <Input value={driverPhone} inputMode="numeric" maxLength={10} onChange={(e) => setDriverPhone(e.target.value.replace(/\D/g, ""))} />
                    </div>
                  </div>
                  <div>
                    <Label className="text-xs">Vehicle number {bill.bajaj ? "* (compulsory for a Bajaj Finance delivery)" : "(optional)"}</Label>
                    <Input value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value.toUpperCase())} />
                  </div>
                  {chargeBlock(false)}
                  {addressBlock}
                  <p className="text-[11px] text-slate-500">The customer gets the delivery OTP on WhatsApp, as from the Order Dispatch screen.</p>
                </div>
              )}

              <Button className="w-full" disabled={!allDone || !mode || finishing || (mode === "delivery" && (chargeMissing || addrBad)) || !groupPhoto || dueLocked} onClick={() => finish()}>
                {finishing ? "Saving..." : mode === "delivery" ? "Out for delivery & send OTP" : mode === "self" ? "Customer took the goods" : "Finish"}
              </Button>
            </div>
            )}
          </div>
        )}

        <BarcodeScanner open={scannerOpen} onClose={() => setScannerOpen(false)} onScan={onScanned} accept={acceptScan} />
        <CameraCapture open={cameraOpen} onClose={() => setCameraOpen(false)} onCapture={onPhoto} title={cameraTitle} />
        <CameraCapture open={groupCamOpen} onClose={() => setGroupCamOpen(false)} onCapture={(f) => void saveGroupPhoto(f)} title="Group photo: all the products together" />
      </DialogContent>
    </Dialog>
    <DeliveryShareDialog share={share} onClose={() => setShare(null)} />
    </>
  );
}
