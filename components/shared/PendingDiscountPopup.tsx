"use client";

import { useExclusivePopup } from "@/lib/popup-queue";
import { isOutdoorUnit } from "@/lib/ac-pair";
import { appConfirm, appPrompt } from "@/components/shared/AppDialogs";
import { useMeSummary } from "@/components/shared/useMeSummary";
import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";
import { playNotificationSound } from "@/lib/notification-sound";

/**
 * Pops up for whoever can decide a discount request — the Cashier (above 7%, up to 10%), the Store Manager (up to
 * 12%) and the Admin (all) — when someone asks for a discount above 7% below a product's selling price: who asked, the product and brand, the percent and the amount.
 * It also shows the product's VSP and selling price (and, to the Store Manager / Admin, the purchase price). The
 * approver can approve the asked price, or type another price per piece and approve that; the salesman then sees it.
 * Checked the moment a discount request is sent or decided (live-update socket), since the person at the counter is waiting.
 */
export function PendingDiscountPopup() {
  const { data: session } = useSession();
  const role = String((session?.user as any)?.role || "").toLowerCase();
  const isReviewer = ["admin", "superadmin", "manager", "cashier"].includes(role);
  const [open, setOpen] = useState<any[]>([]);
  const seen = useRef<Set<string>>(new Set());
  const [dismissed, setDismissed] = useState(false);
  // Another price per piece typed by the approver, per request id.
  const [otherPrice, setOtherPrice] = useState<Record<string, string>>({});
  const seesPurchase = ["admin", "superadmin", "manager"].includes(role);

  // Requests this person may decide come with the shared "my status" query (GET /api/me/summary),
  // refreshed the moment one is sent or decided (live-update socket) — no call of its own.
  const { data: summary } = useMeSummary();
  const pendingList = isReviewer ? summary?.discounts : undefined;

  const check = (rows: any[]) => {
    try {
      const fresh = rows.filter((r) => !seen.current.has(String(r._id)));
      fresh.forEach((r) => seen.current.add(String(r._id)));
      setOpen(rows);
      if (fresh.length > 0) {
        setDismissed(false);
        playNotificationSound();
      }
    } catch {
      /* checked again on the next change */
    }
  };

  useEffect(() => {
    // Not loaded yet, or the check failed: checked again on the next answer.
    if (Array.isArray(pendingList)) check(pendingList);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingList]);

  const showPopup = useExclusivePopup("pending-discount", open.length > 0 && !dismissed);
  if (!isReviewer) return null;

  const decide = async (r: any, decision: "approve" | "reject", price?: number) => {
    let note = "";
    if (decision === "reject") {
      const n = await appPrompt("Reason for rejecting (optional):");
      if (n === null) return;
      note = n;
    }
    const json = await (await fetch("/api/discount-approvals", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r._id, decision, note, ...(price !== undefined ? { price } : {}) }) })).json();
    if (json.success) {
      toast.success(json.message);
      setOpen((prev) => prev.filter((x) => x._id !== r._id));
    } else {
      toast.error(json.error || "Could not save the decision");
    }
  };

  return (
    <Dialog open={showPopup} onOpenChange={(o) => { if (!o) setDismissed(true); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{open.length === 1 ? "Discount approval needed" : `${open.length} discounts need approval`}</DialogTitle>
          <DialogDescription>Someone is waiting at the counter. Check the details and decide.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 max-h-96 overflow-y-auto">
          {open.map((r) => (
            <div key={r._id} className={`rounded-lg border p-3 text-sm ${r.tier === "admin" ? "border-rose-300 bg-rose-50" : "border-amber-200 bg-amber-50"}`}>
              <div className="flex justify-between gap-2">
                <span className="font-bold">{r.itemName}</span>
                <span className="font-black text-rose-700">{r.percent}% off</span>
              </div>
              {isOutdoorUnit({ name: r.itemName, sellingPrice: r.sellingPrice }) && (
                <p className="my-1 rounded bg-sky-100 px-2 py-1 text-[11px] font-semibold text-sky-800">
                  AC outdoor unit: billed at {formatCurrency(r.sellingPrice)}; the VSP shown is the whole AC set (Indoor + Outdoor). New bills no longer ask approval for it.
                </p>
              )}
              <p className="text-xs text-slate-600">{r.brand ? `Brand: ${r.brand} · ` : ""}Qty {r.quantity} · {r.context === "estimate" ? "Estimate" : "Bill"} for {r.customerName}</p>
              <div className="mt-1 grid grid-cols-2 gap-1 text-center text-[11px] sm:grid-cols-4">
                {Number(r.salesPrice) > 0 && Math.abs(Number(r.salesPrice) - (Number(r.vsp) || 0)) >= 0.5 && (
                  <div><p className="text-slate-500">Price (V+NLC + 25%)</p><p className="font-bold text-emerald-700">{formatCurrency(r.salesPrice)}</p></div>
                )}
                <div><p className="text-slate-500">VSP</p><p className="font-bold">{r.vsp ? formatCurrency(r.vsp) : "—"}</p></div>
                <div><p className="text-slate-500">Selling price</p><p className="font-bold">{formatCurrency(r.sellingPrice)}</p></div>
                {seesPurchase && <div><p className="text-slate-500">Purchase price</p><p className="font-bold">{r.purchasePrice ? formatCurrency(r.purchasePrice) : "—"}</p></div>}
              </div>
              <div className="mt-1 grid grid-cols-3 gap-1 text-center text-[11px]">
                <div><p className="text-slate-500">Asked price</p><p className="font-bold">{formatCurrency(r.price)}</p></div>
                <div><p className="text-slate-500">Discount</p><p className="font-bold text-rose-700">{r.percent}%</p></div>
                <div><p className="text-slate-500">Less (total)</p><p className="font-bold text-rose-700">{formatCurrency(((r.salesPrice || r.vsp || r.sellingPrice) - r.price) * (r.quantity || 1))}</p></div>
              </div>
              <p className="mt-1 text-xs">Requested by <b>{r.requestedBy}</b> <span className="capitalize text-slate-500">({r.requestedByRole})</span>{r.tier === "admin" ? " · above 12%, Admin only" : r.tier === "manager" ? " · 11–12%, Store Manager" : " · 8–10%, Cashier"}</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700" onClick={() => decide(r, "approve")}>Approve {formatCurrency(r.price)}</Button>
                <Button size="sm" variant="outline" className="h-7 text-xs text-rose-700 border-rose-300" onClick={() => decide(r, "reject")}>Reject</Button>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <Input
                  inputMode="decimal"
                  placeholder="Other price per piece (₹)"
                  className="h-7 text-xs"
                  value={otherPrice[r._id] || ""}
                  onChange={(e) => setOtherPrice((m) => ({ ...m, [r._id]: e.target.value.replace(/[^0-9.]/g, "") }))}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0 text-xs border-emerald-400 text-emerald-700"
                  disabled={!(Number(otherPrice[r._id]) > 0)}
                  onClick={() => decide(r, "approve", Number(otherPrice[r._id]))}
                >
                  Approve this price
                </Button>
              </div>
              {Number(otherPrice[r._id]) > 0 && (r.salesPrice || r.vsp || r.sellingPrice) > 0 && (
                <p className="mt-0.5 text-[10px] text-slate-500">
                  = {Math.round((((r.salesPrice || r.vsp || r.sellingPrice) - Number(otherPrice[r._id])) / (r.salesPrice || r.vsp || r.sellingPrice)) * 10000) / 100}% off the {r.salesPrice ? "price list" : r.vsp ? "VSP" : "selling price"}
                </p>
              )}
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setDismissed(true)}>Later</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
