"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * Admin only: put back the purchase cost that price-sheet uploads changed (GET / POST /api/items/price-restore).
 * Lists each product with its original cost and the sheet changes; tick and Restore.
 */
export function PriceRestoreDialog({ open, onOpenChange, onApplied }: { open: boolean; onOpenChange: (o: boolean) => void; onApplied: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRows(null);
    fetch("/api/items/price-restore")
      .then((r) => r.json())
      .then((j) => {
        if (!j.success) throw new Error(j.error || "Could not load the list");
        setRows(j.data);
        setPicked(new Set(j.data.map((r: any) => r.itemId)));
      })
      .catch((e) => {
        toast.error(e.message);
        setRows([]);
      });
  }, [open]);

  const shown = useMemo(() => (rows || []).filter((r) => !search || r.name.toLowerCase().includes(search.toLowerCase())), [rows, search]);

  const restore = async () => {
    if (picked.size === 0) return toast.error("Tick at least one product.");
    setBusy(true);
    try {
      const j = await (
        await fetch("/api/items/price-restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemIds: [...picked] }) })
      ).json();
      if (!j.success) throw new Error(j.error || "Could not restore");
      toast.success(j.message);
      onApplied();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Restore purchase cost changed by price sheets</DialogTitle>
          <DialogDescription>
            Until 17 Nov, uploading a price sheet also changed the purchase cost. These products can go back to the cost they had before the first
            sheet changed it. Products with a purchase entry after that are not listed (their cost comes from the bill). Bills already made keep the
            cost they were sold at. VSP is not touched.
          </DialogDescription>
        </DialogHeader>
        {rows === null ? (
          <p className="text-sm text-slate-500">Working it out...</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing to restore.</p>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search product..." className="h-8 max-w-xs text-xs" />
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setPicked(new Set(rows.map((r) => r.itemId)))}>Tick all ({rows.length})</Button>
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setPicked(new Set())}>Untick all</Button>
              <span className="text-xs text-slate-500">{picked.size} ticked</span>
            </div>
            <div className="max-h-[55vh] overflow-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="p-2 w-8" />
                    <th className="p-2 text-left">Product</th>
                    <th className="p-2 text-right">Cost now</th>
                    <th className="p-2 text-right">Original cost</th>
                    <th className="p-2 text-left">Changed by sheets</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {shown.map((r) => (
                    <tr key={r.itemId}>
                      <td className="p-2 text-center">
                        <input
                          type="checkbox"
                          checked={picked.has(r.itemId)}
                          onChange={(e) =>
                            setPicked((p) => {
                              const n = new Set(p);
                              if (e.target.checked) n.add(r.itemId);
                              else n.delete(r.itemId);
                              return n;
                            })
                          }
                        />
                      </td>
                      <td className="p-2 font-semibold">{r.name}</td>
                      <td className="p-2 text-right font-mono text-rose-700">{formatCurrency(r.currentCost)}</td>
                      <td className="p-2 text-right font-mono font-bold text-emerald-700">{formatCurrency(r.originalCost)}</td>
                      <td className="p-2 text-[10px] text-slate-600">
                        {r.changes.map((c: any, i: number) => (
                          <p key={i}>
                            {fmtDate(c.at)} · {c.by} · {c.sheet}: {formatCurrency(c.oldCost)} → {formatCurrency(c.newCost)}
                          </p>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={restore} disabled={busy || !rows?.length} className="bg-[#3F63AD] text-white">
            {busy ? "Restoring..." : `Restore ${picked.size} product${picked.size === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
