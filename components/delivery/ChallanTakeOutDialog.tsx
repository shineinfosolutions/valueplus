"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BarcodeScanner } from "@/components/shared/BarcodeScanner";
import { CameraCapture } from "@/components/shared/CameraCapture";
import { checkSerialOnBill, serialsOnBill } from "@/lib/delivery-serial";

export interface ChallanForTakeOut {
  challanNo: string;
  destinationParty: string;
  destinationAddress?: string;
  itemName: string;
  serialImei: string;
  quantity: number;
  pieces: number;
  driverName?: string;
  driverPhone?: string;
  vehicleNo?: string;
}

const SIDES = ["Front", "Back", "Side"] as const;

/**
 * Taking a delivery challan's goods out of the store (owner, 2026-11-23): scan every piece, front / back / side photos,
 * a group photo, the driver (filled from the challan); then Out for delivery. `initialScan` comes from the Scan button.
 */
export function ChallanTakeOutDialog({
  challan,
  onClose,
  onDone,
  initialScan,
}: {
  challan: ChallanForTakeOut | null;
  onClose: () => void;
  onDone?: () => void;
  initialScan?: { code: string; photo: File } | null;
}) {
  const [scans, setScans] = useState<{ code: string; photo: File }[]>([]);
  const [shots, setShots] = useState<File[]>([]);
  const [group, setGroup] = useState<File | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cam, setCam] = useState<"" | "side" | "group">("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [vehicleNo, setVehicleNo] = useState("");
  const [saving, setSaving] = useState(false);
  const no = challan?.challanNo || "";

  useEffect(() => {
    if (!challan) return;
    setScans(initialScan ? [initialScan] : []);
    setShots([]);
    setGroup(null);
    setDriverName(challan.driverName || "");
    setDriverPhone(String(challan.driverPhone || "").replace(/\D/g, "").slice(-10));
    setVehicleNo(String(challan.vehicleNo || "").toUpperCase());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [no]);

  if (!challan) return null;
  const need = Math.max(1, challan.pieces || 1);
  const hasSerials = serialsOnBill([{ serialNumber: challan.serialImei }]).length > 0;
  const allScanned = scans.length >= need;

  const onScanned = (code: string, photo: File) => {
    setScannerOpen(false);
    if (hasSerials && !checkSerialOnBill(code, [{ serialNumber: challan.serialImei }]).matched) {
      toast.error(`The scanned serial (${code}) is not on challan ${no}. Scan the product on this challan.`);
      return;
    }
    if (scans.some((s) => s.code.toUpperCase() === code.toUpperCase())) {
      toast.error(`${code} is already scanned.`);
      return;
    }
    const next = [...scans, { code, photo }];
    setScans(next);
    toast.success(`✓ Scanned ${next.length} of ${need}.`);
    if (next.length < need) setTimeout(() => setScannerOpen(true), 700);
  };

  const save = async () => {
    setSaving(true);
    try {
      const form = new FormData();
      form.append("challanNo", no);
      for (const s of scans) {
        form.append("serial", s.code);
        form.append("scan", s.photo);
      }
      for (const f of shots) form.append("photo", f);
      if (group) form.append("group", group);
      form.append("driverName", driverName);
      form.append("driverPhone", driverPhone);
      form.append("vehicleNo", vehicleNo);
      const json = await (await fetch("/api/delivery-challans/take-out", { method: "POST", body: form })).json();
      if (!json.success) return toast.error(json.error || "Could not take the goods out.");
      toast.success(`🚚 Challan ${no} is out for delivery.`);
      onDone?.();
      onClose();
    } catch {
      toast.error("Could not save. Check the connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const ready = allScanned && shots.length >= 3 && !!group && driverName.trim() && driverPhone.length === 10;

  return (
    <Dialog open={!!challan} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Take out of store - Challan {no}</DialogTitle>
          <DialogDescription>
            {challan.destinationParty} · {challan.itemName} x{challan.quantity}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div className={`space-y-1.5 rounded-xl border p-3 ${allScanned ? "border-emerald-300 bg-emerald-50/60" : "border-sky-200 bg-sky-50/50"}`}>
            <p className="text-xs font-black">1. Scan every piece&apos;s serial / IMEI / QR * ({scans.length} of {need})</p>
            {hasSerials && <p className="text-[11px] text-slate-500">On the challan: {challan.serialImei}</p>}
            {scans.map((s) => (
              <p key={s.code} className="text-[11px] font-bold text-emerald-700 break-all">
                ✓ {s.code}{" "}
                <button type="button" className="text-rose-600" onClick={() => setScans((x) => x.filter((y) => y.code !== s.code))}>×</button>
              </p>
            ))}
            <Button size="sm" disabled={allScanned} onClick={() => setScannerOpen(true)}>📦 {allScanned ? "All scanned" : "Scan"}</Button>
          </div>

          <div className={`space-y-1.5 rounded-xl border p-3 ${allScanned ? "" : "opacity-50"}`}>
            <p className="text-xs font-black">2. Front, back and side photos * ({shots.length} of 3)</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={!allScanned || shots.length >= 3} onClick={() => setCam("side")}>
                📷 {shots.length < 3 ? `Take ${SIDES[shots.length]} photo` : "Done"}
              </Button>
              {shots.length > 0 && <Button size="sm" variant="ghost" onClick={() => setShots([])}>Retake</Button>}
              {shots.map((f, i) => <img key={i} src={URL.createObjectURL(f)} alt={SIDES[i]} className="h-12 w-12 rounded-md border object-cover" />)}
            </div>
            <p className="text-xs font-black">Group photo * (all the goods together)</p>
            <div className="flex items-center gap-2">
              <Button size="sm" variant={group ? "outline" : "default"} disabled={!allScanned} onClick={() => setCam("group")}>📷 {group ? "Retake group photo" : "Take group photo"}</Button>
              {group && <img src={URL.createObjectURL(group)} alt="Group" className="h-12 w-12 rounded-md border object-cover" />}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border p-3">
            <p className="text-xs font-black">3. Driver</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Driver name *</Label>
                <Input value={driverName} onChange={(e) => setDriverName(e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">Driver mobile *</Label>
                <Input value={driverPhone} inputMode="numeric" maxLength={10} onChange={(e) => setDriverPhone(e.target.value.replace(/\D/g, ""))} />
              </div>
            </div>
            <div>
              <Label className="text-xs">Vehicle number</Label>
              <Input value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value.toUpperCase())} />
            </div>
          </div>

          <Button className="w-full bg-[#3F63AD] text-white" disabled={!ready || saving} onClick={save}>
            {saving ? "Saving..." : "🚚 Out for delivery"}
          </Button>
        </div>

        <BarcodeScanner
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onScan={onScanned}
          title="Scan the serial / IMEI / QR code"
          accept={(code) =>
            hasSerials && !checkSerialOnBill(code, [{ serialNumber: challan.serialImei }]).matched && /^(\d{8}|\d{12,14})$/.test(code.trim())
              ? `${code} is the company barcode of the box. Scan the serial number sticker.`
              : true
          }
        />
        <CameraCapture
          open={!!cam}
          onClose={() => setCam("")}
          onCapture={(f) => {
            if (cam === "group") setGroup(f);
            else setShots((x) => [...x, f].slice(0, 3));
            setCam("");
          }}
          title={cam === "group" ? "Group photo: all the goods together" : `${SIDES[Math.min(shots.length, 2)]} photo`}
        />
      </DialogContent>
    </Dialog>
  );
}
