"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StoreExitDialog, type StoreExitBill } from "@/components/delivery/StoreExitDialog";
import { amountStatusText } from "@/lib/store-exit-due";
import { DeliveryShareDialog, type DeliveryShare } from "@/components/delivery/DeliveryShareDialog";
import { StoreExitPhotos } from "@/components/delivery/StoreExitPhotos";
import { cn, formatDate } from "@/lib/utils";

/** "handover": bills billed as Immediate Handover, waiting for their scan + photos at the counter. */
type Tab = "todo" | "handover" | "done";
const TAB_LABEL: Record<Tab, string> = { todo: "To take out", handover: "Immediate handover", done: "Taken out" };
const EMPTY: Record<Tab, string> = {
  todo: "No bill is waiting to be taken out.",
  handover: "No Immediate Handover bill is waiting for its scan.",
  done: "Nothing taken out yet.",
};

/**
 * The goods that are leaving the store: bills still to take out (scan + photos, then delivery or the customer taking
 * them) and the ones already taken out. A salesman sees only his own bills (the server decides).
 * `onSkipScan` (Admin / Manager) lets a bill go out for delivery without the scan, with a reason.
 */
export function TakeOutList({
  tabs = ["todo", "done"],
  onChanged,
  onSkipScan,
  initialTab,
  labels,
}: {
  tabs?: Tab[];
  onChanged?: () => void;
  onSkipScan?: (bill: any) => void;
  initialTab?: Tab;
  /** Tab names for this screen (Pending Deliveries: "Immediate Handover" / "Scheduled Delivery"). */
  labels?: Partial<Record<Tab, string>>;
}) {
  const [tab, setTab] = useState<Tab>(initialTab || tabs[0]);
  const [search, setSearch] = useState("");
  const [bill, setBill] = useState<StoreExitBill | null>(null);
  const [viewing, setViewing] = useState<any | null>(null);
  // A delivered bill's photos + message for the shop's WhatsApp group (Admin / Manager, who may open the photos).
  const [share, setShare] = useState<DeliveryShare | null>(null);
  const [sharing, setSharing] = useState("");
  const shareDone = async (r: any) => {
    setSharing(r.invoiceNumber);
    try {
      const files: File[] = [];
      for (const l of r.storeExit?.lines || []) {
        // Photo 0 of each product is its serial barcode scan, photo 1 its front: those two go in the small picture.
        for (let n = 0; n < Math.min(2, Number(l.photoCount) || 0); n++) {
          const res = await fetch(`/api/delivery/store-exit?invoiceNumber=${encodeURIComponent(r.invoiceNumber)}&line=${l.lineIndex}&n=${n}`);
          if (!res.ok) continue;
          const blob = await res.blob();
          files.push(new File([blob], `${r.invoiceNumber}-${l.lineIndex}-${n + 1}.jpg`, { type: blob.type || "image/jpeg" }));
        }
      }
      const se = r.storeExit || {};
      setShare({
        invoiceNumber: r.invoiceNumber,
        customerName: r.customerName,
        customerPhone: r.customerPhone,
        products: (r.products || []).map((p: any) => (p.quantity > 1 ? `${p.itemName} x${p.quantity}` : p.itemName)),
        at: se.completedAt || new Date(),
        by: se.completedBy || "Staff",
        how: se.mode === "handover" ? "Immediate handover" : se.mode === "self" ? `Taken by ${se.takenByName || "the customer"}` : "Sent for delivery",
        status: se.mode === "delivery" ? "Out for delivery" : "Delivered",
        sellingDate: String(r.date || "").slice(0, 10),
        amountStatus: amountStatusText(Number(r.due) || 0, r.dueApproval),
        files,
      });
    } finally {
      setSharing("");
    }
  };

  const q = search.trim();
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["store-exit", tab, q],
    queryFn: async () => {
      const res = await fetch(`/api/delivery/store-exit?list=${tab}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Could not load the bills.");
      return json as { data: any[]; canViewPhotos: boolean };
    },
    meta: { live: true },
  });
  const rows = data?.data || [];
  const canView = !!data?.canViewPhotos;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {tabs.length > 1 &&
          tabs.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn("px-3 h-8 rounded-full border text-xs font-bold", tab === t ? "bg-[#30539C] border-[#30539C] text-white" : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50")}
            >
              {labels?.[t] || TAB_LABEL[t]}
            </button>
          ))}
        <Input className="max-w-xs h-8" placeholder="Search bill no, customer or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button size="sm" variant="outline" onClick={() => refetch()}>Refresh</Button>
      </div>
      {!q && tab === "todo" && <p className="text-xs text-slate-500 mb-2">Bills of the last 14 days. Search a bill number to find an older one.</p>}
      {tab === "handover" && <p className="text-xs text-slate-500 mb-2">Billed as Immediate Handover (every salesman's bills). Scan and photograph the products the customer takes now and hand them over; the rest can be handed over later. The bill is marked Delivered when every product is handed over.</p>}

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading...</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">{EMPTY[tab]}</p>
      ) : (
        <div className="space-y-2">
          {rows.map((r: any) => (
            <div key={r.invoiceNumber} className="rounded-xl border bg-white p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-black text-slate-800">
                  {r.invoiceNumber} <span className="font-semibold text-slate-500">· {formatDate(r.date)}</span>
                </p>
                <p className="text-xs text-slate-600">{r.customerName}{r.customerPhone ? ` · ${r.customerPhone}` : ""}{(canView || tab === "handover") && r.salesExecutive ? ` · ${r.salesExecutive}` : ""}</p>
                <p className="text-[11px] text-slate-500 truncate">{r.products.map((p: any) => `${p.itemName} x${p.quantity}`).join(", ")}</p>
                {tab === "todo" && r.expectedDeliveryDate && (
                  <p className="text-[11px] font-bold text-[#30539C]">🚚 Delivery date: {formatDate(r.expectedDeliveryDate)}</p>
                )}
                {tab === "done" && r.storeExit && (
                  <p className="text-[11px] font-bold text-emerald-700">
                    {r.storeExit.mode === "handover"
                      ? "Immediate handover at the counter"
                      : r.storeExit.mode === "self"
                        ? `Taken by ${r.storeExit.takenByName} (${r.storeExit.takenByPhone}) in person`
                        : "Sent for delivery"}
                    {" · "}by {r.storeExit.completedBy}
                    {r.storeExit.lines.some((l: any) => !l.serialMatched) && <span className="text-amber-700"> · serial not matched on some product</span>}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {tab !== "done" ? (
                  <>
                    {r.storeExit?.lines?.some((l: any) => l.handedOverAt) ? (
                      <Badge variant="outline" className="text-[10px] border-amber-300 bg-amber-50 text-amber-800">
                        {tab === "handover" ? "Part handed over" : "Customer took some"} ({r.storeExit.lines.filter((l: any) => l.handedOverAt).length} of {r.products.length})
                      </Badge>
                    ) : (
                      r.storeExit?.lines?.length > 0 && <Badge variant="outline" className="text-[10px]">{r.storeExit.lines.length} of {r.products.length} checked</Badge>
                    )}
                    <Button size="sm" onClick={() => setBill(r)}>{tab === "handover" ? "Scan & hand over" : "Take out"}</Button>
                    {onSkipScan && tab === "todo" && (
                      <Button size="sm" variant="ghost" className="text-xs text-slate-500" onClick={() => onSkipScan(r)} title="Send for delivery without the scan (needs a reason)">
                        Skip scan
                      </Button>
                    )}
                  </>
                ) : (
                  canView && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => setViewing(r)}>📷 Store photos</Button>
                      <Button size="sm" variant="outline" className="border-emerald-300 text-emerald-700" disabled={sharing === r.invoiceNumber} onClick={() => shareDone(r)}>
                        {sharing === r.invoiceNumber ? "Getting photos..." : "Share to WhatsApp"}
                      </Button>
                    </>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <StoreExitDialog bill={bill} onClose={() => setBill(null)} onChanged={() => { refetch(); onChanged?.(); }} />
      {viewing && (
        <StoreExitPhotos
          chip={false}
          open={!!viewing}
          onOpenChange={(o) => { if (!o) setViewing(null); }}
          invoiceNumber={viewing.invoiceNumber}
          lines={viewing.storeExit?.lines || []}
          by={viewing.storeExit?.completedBy}
        />
      )}
      <DeliveryShareDialog share={share} onClose={() => setShare(null)} />
    </div>
  );
}
