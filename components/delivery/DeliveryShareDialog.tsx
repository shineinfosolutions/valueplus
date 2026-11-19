"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/**
 * After a delivery (immediate handover, customer took it, or the delivery boy's OTP proof): share the delivery photos
 * and a message to the shop's WhatsApp group (owner, 2026-11-19). WhatsApp lets no app post to a group by itself, so
 * this opens the phone's share sheet with the photos and the text attached; the person picks the group (WhatsApp keeps
 * it at the top after the first time). Where files cannot be shared (a computer), WhatsApp opens with the text only.
 */
export interface DeliveryShare {
  invoiceNumber: string;
  customerName?: string;
  customerPhone?: string;
  products: string[];
  at: Date | string;
  by: string;
  how: string; // "Immediate handover" / "Taken by the customer" / "Delivered by delivery boy"
  files: File[];
}

const maskPhone = (p?: string) => {
  const d = String(p || "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `${d.slice(0, 2)}xxxxxx${d.slice(-2)}` : "";
};

export function deliveryMessage(d: DeliveryShare): string {
  const when = new Date(d.at).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
  const phone = maskPhone(d.customerPhone);
  return [
    `✅ *Delivered*: Bill ${d.invoiceNumber}`,
    `Customer: ${d.customerName || "—"}${phone ? ` (${phone})` : ""}`,
    `Product${d.products.length === 1 ? "" : "s"}: ${d.products.join(", ") || "—"}`,
    `Delivery date: ${when}`,
    `Delivered by: ${d.by} (${d.how})`,
  ].join("\n");
}

export function DeliveryShareDialog({ share, onClose }: { share: DeliveryShare | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!share) return null;
  const text = deliveryMessage(share);

  const send = async () => {
    setBusy(true);
    try {
      const nav: any = typeof navigator !== "undefined" ? navigator : null;
      if (share.files.length > 0 && nav?.canShare?.({ files: share.files, text })) {
        await nav.share({ files: share.files, text });
        onClose();
        return;
      }
      if (nav?.share && share.files.length === 0) {
        await nav.share({ text });
        onClose();
        return;
      }
      // A computer: WhatsApp (Web) with the text; the photos are attached by hand there.
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
      if (share.files.length > 0) toast.info("This device cannot attach the photos from here: attach them in WhatsApp.");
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
            {share.files.length} photo{share.files.length === 1 ? "" : "s"} and this message. Pick the shop&apos;s group in WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <pre className="whitespace-pre-wrap rounded-lg border bg-slate-50 p-3 text-xs text-slate-800">{text}</pre>
        {share.files.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto">
            {share.files.slice(0, 8).map((f, i) => (
              <img key={i} src={URL.createObjectURL(f)} alt="" className="h-14 w-14 shrink-0 rounded-md border object-cover" />
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Skip</Button>
          <Button onClick={send} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-700">
            {busy ? "Opening..." : "Share to WhatsApp group"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
