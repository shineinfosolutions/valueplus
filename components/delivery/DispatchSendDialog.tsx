"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { openWhatsApp } from "@/lib/whatsapp-open";
import { customerDispatchMessage, driverDispatchMessage, type DispatchInfo } from "@/lib/delivery-messages";

/**
 * After a bill goes Out for Delivery (and from Resend): two WhatsApp messages, one button each, because the phone
 * opens WhatsApp for one person at a time. The customer's has the products, driver and OTP; the driver's has the
 * customer, address and products (no OTP).
 */
export function DispatchSendDialog({ info, onClose }: { info: DispatchInfo | null; onClose: () => void }) {
  const [sent, setSent] = useState<{ customer: boolean; driver: boolean }>({ customer: false, driver: false });
  useEffect(() => setSent({ customer: false, driver: false }), [info?.invoiceNumber]);
  if (!info) return null;

  const send = (who: "customer" | "driver") => {
    if (who === "customer") openWhatsApp(info.customerPhone, customerDispatchMessage(info));
    else openWhatsApp(info.driverPhone, driverDispatchMessage(info));
    setSent((s) => ({ ...s, [who]: true }));
  };
  const btn = (done: boolean) =>
    done ? "w-full justify-start bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-100" : "w-full justify-start bg-emerald-600 text-white hover:bg-emerald-700";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Send WhatsApp - #{info.invoiceNumber}</DialogTitle>
          <DialogDescription>Send both: one message to the customer and one to the driver.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Button className={btn(sent.customer)} onClick={() => send("customer")}>
            {sent.customer ? "✓ Sent" : "1."} Send to customer ({info.customerName || "Customer"})
          </Button>
          <p className="text-[11px] text-slate-500 -mt-1 pl-1">Products, driver details, delivery OTP, tracking link</p>
          <Button className={btn(sent.driver)} onClick={() => send("driver")} disabled={!info.driverPhone}>
            {sent.driver ? "✓ Sent" : "2."} Send to driver ({info.driverName || "Driver"})
          </Button>
          <p className="text-[11px] text-slate-500 -mt-1 pl-1">Customer name, mobile, address, products with quantity (no OTP)</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{sent.customer && sent.driver ? "Done" : "Close"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
