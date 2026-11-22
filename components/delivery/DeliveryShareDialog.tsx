"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/**
 * After a delivery (immediate handover, customer took it, or the delivery boy's OTP proof): ONE message to the shop's
 * WhatsApp group (owner, 2026-11-20): one picture made of all the photos (a collage, sent with the text as its
 * caption) and a short text with a link to every photo full size (app/p/[code], no sign-in, 30 days). WhatsApp lets
 * no app post to a group by itself, so this opens the phone's share sheet; the person picks the group. Where files
 * cannot be shared (a computer), WhatsApp opens with the text and the link only.
 */
export interface DeliveryShare {
  invoiceNumber: string;
  customerName?: string;
  customerPhone?: string;
  products: string[];
  at: Date | string;
  by: string;
  how: string; // "Immediate handover" / "Taken by the customer" / "Delivered by delivery boy"
  /** "Delivered" / "Out for delivery" (owner's format, 2026-11-22). */
  status?: string;
  /** The bill date (YYYY-MM-DD): "Selling date", and same day / N days after sale. */
  sellingDate?: string;
  /** "Full paid" / "Due ₹2,000 (approved by Admin)". */
  amountStatus?: string;
  files: File[];
}

const dayText = (d: Date | string) =>
  new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const istDay = (d: Date | string) => new Date(new Date(d).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000);

/** "Same day delivery" / "Delivered 3 days after sale" (or "Sent ..." when it went out for delivery). */
export function deliveryGapText(sellingDate: string | undefined, at: Date | string, status = "Delivered"): string {
  const sold = String(sellingDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sold)) return "";
  const gap = daysBetween(sold, istDay(at));
  if (gap <= 0) return status === "Delivered" ? "Same day delivery" : "Sent the same day";
  return `${status === "Delivered" ? "Delivered" : "Sent"} ${gap} day${gap === 1 ? "" : "s"} after sale`;
}

const maskPhone = (p?: string) => {
  const d = String(p || "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `${d.slice(0, 2)}xxxxxx${d.slice(-2)}` : "";
};

/**
 * The group message in the owner's format (2026-11-22); *...* is bold in WhatsApp. The photos travel as one small
 * picture with this text as its caption (WhatsApp cannot put pictures between the lines).
 */
export function deliveryMessage(d: DeliveryShare, _photoUrl?: string): string {
  const status = d.status || "Delivered";
  const sold = String(d.sellingDate || "").slice(0, 10);
  const gap = deliveryGapText(sold, d.at, status);
  return [
    `${status === "Delivered" ? "✅" : "🚚"} Delivery status: ${status}`,
    `*Name: ${(d.customerName || "Customer").trim()}*`,
    `*Products:*`,
    ...(d.products.length ? d.products.map((p, i) => `${i + 1}. ${p}`) : ["—"]),
    `*Delivery date:*`,
    dayText(d.at),
    `*Selling date:*`,
    `${/^\d{4}-\d{2}-\d{2}$/.test(sold) ? dayText(`${sold}T12:00:00+05:30`) : "—"}${gap ? ` ${gap}` : ""}`,
    `*Amount status: ${d.amountStatus || "Full paid"}*`,
  ].join("\n");
}

const loadImage = (f: File) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(f);
  });

/**
 * All the photos in one small picture (owner, 2026-11-22: small size): a grid of up to 12 (2 or 3 per row), each
 * cropped square, 840 px wide, JPEG quality 0.7 (about 100-150 KB).
 */
export async function makeCollage(files: File[]): Promise<File | null> {
  const list = files.slice(0, 12);
  if (list.length === 0) return null;
  const imgs = await Promise.all(list.map(loadImage));
  const cols = imgs.length === 1 ? 1 : imgs.length <= 4 ? 2 : 3;
  const rows = Math.ceil(imgs.length / cols);
  const gap = 4;
  const cell = Math.floor((840 - gap * (cols - 1)) / cols);
  const canvas = document.createElement("canvas");
  canvas.width = cell * cols + gap * (cols - 1);
  canvas.height = cell * rows + gap * (rows - 1);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  imgs.forEach((img, i) => {
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, (i % cols) * (cell + gap), Math.floor(i / cols) * (cell + gap), cell, cell);
  });
  const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.7));
  return blob ? new File([blob], "delivery-photos.jpg", { type: "image/jpeg" }) : null;
}

export function DeliveryShareDialog({ share, onClose }: { share: DeliveryShare | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [photoUrl, setPhotoUrl] = useState("");
  const [collage, setCollage] = useState<File | null>(null);
  const [preparing, setPreparing] = useState(false);

  // Get the photo link and build the collage as soon as the box opens.
  useEffect(() => {
    setPhotoUrl("");
    setCollage(null);
    if (!share) return;
    let gone = false;
    setPreparing(true);
    Promise.all([
      fetch(`/api/delivery/photo-link?invoiceNumber=${encodeURIComponent(share.invoiceNumber)}`)
        .then((r) => r.json())
        .then((j) => (j.success ? String(j.data?.url || "") : ""))
        .catch(() => ""),
      makeCollage(share.files).catch(() => null),
    ]).then(([url, pic]) => {
      if (gone) return;
      setPhotoUrl(url);
      setCollage(pic);
      setPreparing(false);
    });
    return () => {
      gone = true;
    };
  }, [share]);

  const preview = useMemo(() => (collage ? URL.createObjectURL(collage) : ""), [collage]);
  if (!share) return null;
  const text = deliveryMessage(share, photoUrl);

  const send = async () => {
    setBusy(true);
    try {
      const nav: any = typeof navigator !== "undefined" ? navigator : null;
      if (collage && nav?.canShare?.({ files: [collage], text })) {
        await nav.share({ files: [collage], text });
        onClose();
        return;
      }
      if (nav?.share && !collage) {
        await nav.share({ text });
        onClose();
        return;
      }
      // A computer: WhatsApp (Web) with the text; the link opens every photo.
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
      onClose();
    } catch (e: any) {
      // The person closed the share sheet: nothing to do.
      if (e?.name !== "AbortError") toast.error("Could not open WhatsApp.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Send to the WhatsApp group</DialogTitle>
          <DialogDescription>
            One message: {share.files.length > 1 ? `one picture of all ${share.files.length} photos` : share.files.length === 1 ? "the photo" : "no photo"} and this text. Pick the shop&apos;s group in WhatsApp.
          </DialogDescription>
        </DialogHeader>
        {preview && <img src={preview} alt="All the photos" className="max-h-56 w-full rounded-lg border object-contain bg-slate-50" />}
        <pre className="whitespace-pre-wrap break-all rounded-lg border bg-slate-50 p-3 text-xs text-slate-800">{text}</pre>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Skip</Button>
          <Button onClick={send} disabled={busy || preparing} className="bg-emerald-600 text-white hover:bg-emerald-700">
            {preparing ? "Preparing..." : busy ? "Opening..." : "Share to WhatsApp group"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
