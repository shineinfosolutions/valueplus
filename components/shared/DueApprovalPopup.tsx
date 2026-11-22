"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useExclusivePopup } from "@/lib/popup-queue";
import { appPrompt } from "@/components/shared/AppDialogs";
import { playNotificationSound } from "@/lib/notification-sound";

const inr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

/**
 * The Admin's popup for a bill whose goods are about to leave the store with money still due (owner, 2026-11-22):
 * the bill (customer, products, total, paid, due, who asked) with Approve / Reject. Checked every 20 seconds.
 */
export function DueApprovalPopup() {
  const { data: session } = useSession();
  const role = String((session?.user as any)?.role || "").toLowerCase();
  const isAdmin = role === "admin" || role === "superadmin";
  const queryClient = useQueryClient();
  const [dismissed, setDismissed] = useState(false);
  const seen = useRef(new Set<string>());

  const { data: rows = [] } = useQuery({
    queryKey: ["store-exit-due-approvals"],
    enabled: isAdmin,
    refetchInterval: 20000,
    queryFn: async () => {
      const json = await (await fetch("/api/delivery/store-exit?dueApprovals=1")).json();
      return json.success ? (json.data as any[]) : [];
    },
  });

  useEffect(() => {
    const fresh = rows.filter((r: any) => !seen.current.has(r.invoiceNumber));
    fresh.forEach((r: any) => seen.current.add(r.invoiceNumber));
    if (fresh.length > 0) {
      setDismissed(false);
      try {
        playNotificationSound();
      } catch {
        /* no sound */
      }
    }
  }, [rows]);

  const show = useExclusivePopup("store-exit-due", isAdmin && rows.length > 0 && !dismissed);
  if (!isAdmin) return null;

  const decide = async (r: any, decision: "approve" | "reject") => {
    let note = "";
    if (decision === "reject") {
      const n = await appPrompt("Reason for not approving (optional):");
      if (n === null) return;
      note = n;
    }
    const json = await (
      await fetch("/api/delivery/store-exit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "due-decide", invoiceNumber: r.invoiceNumber, decision, note }),
      })
    ).json();
    if (!json.success) return toast.error(json.error || "Could not save the decision.");
    toast.success(decision === "approve" ? `${r.invoiceNumber}: approved, the goods can leave.` : `${r.invoiceNumber}: not approved.`);
    queryClient.invalidateQueries({ queryKey: ["store-exit-due-approvals"] });
  };

  return (
    <Dialog open={show} onOpenChange={(o) => !o && setDismissed(true)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{rows.length === 1 ? "Approve goods leaving with money due" : `${rows.length} bills: goods leaving with money due`}</DialogTitle>
          <DialogDescription>The goods leave the store only after you approve.</DialogDescription>
        </DialogHeader>
        <div className="max-h-96 space-y-2 overflow-y-auto">
          {rows.map((r: any) => (
            <div key={r.invoiceNumber} className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
              <div className="flex justify-between gap-2">
                <span className="font-bold">{r.invoiceNumber}</span>
                <span className="font-black text-rose-700">Due {inr(r.due)}</span>
              </div>
              <p className="text-xs text-slate-700">{r.customerName}{r.customerPhone ? ` · ${r.customerPhone}` : ""} · {r.date}</p>
              <p className="mt-1 text-xs text-slate-600">{(r.products || []).join(", ")}</p>
              <div className="mt-1 grid grid-cols-3 gap-1 text-center text-[11px]">
                <div><p className="text-slate-500">Bill</p><p className="font-bold">{inr(r.total)}</p></div>
                <div><p className="text-slate-500">Paid</p><p className="font-bold text-emerald-700">{inr(r.paid)}</p></div>
                <div><p className="text-slate-500">Due</p><p className="font-bold text-rose-700">{inr(r.due)}</p></div>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">Asked by {r.requestedBy || "staff"}{r.salesExecutive ? ` · salesman ${r.salesExecutive}` : ""}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => decide(r, "approve")}>Approve</Button>
                <Button size="sm" variant="outline" className="border-rose-300 text-rose-700" onClick={() => decide(r, "reject")}>Reject</Button>
                <Button size="sm" variant="ghost" onClick={() => window.open(`/invoice?id=${encodeURIComponent(r.invoiceNumber)}`, "_blank")}>Open bill</Button>
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
