"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";
const esc = (v: any) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

/**
 * The Opening row of a product's Purchase & Sales Ledger, opened like a bill (owner, 2026-11-18): the product, the
 * opening quantity, rate and value, when the product was added, and every change of its purchase cost (price-sheet
 * uploads, the Admin's restore), from GET /api/reports/product-ledger `openingDetail`. Can be printed.
 */
export function OpeningDetailDialog({ open, onClose, product, row, detail }: { open: boolean; onClose: () => void; product: any; row: any; detail: any }) {
  if (!row) return null;
  const qty = Number(row.qtyIn || 0) - Number(row.qtyOut || 0);
  const changes: any[] = detail?.costChanges || [];

  const print = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    const rows = changes
      .map((c) => `<tr><td>${esc(fmt(c.at))}</td><td>${esc(c.by)}</td><td>${esc(c.sheet)}</td><td class="n">${esc(formatCurrency(c.oldCost))}</td><td class="n">${esc(formatCurrency(c.newCost))}</td></tr>`)
      .join("");
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Opening stock ${esc(product?.name)}</title>
<style>body{font-family:Arial,sans-serif;font-size:12px;margin:20px}h2{margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:10px}th,td{border:1px solid #333;padding:4px 6px}th{background:#eee}.n{text-align:right}</style></head>
<body><h2>Opening stock</h2><p>${esc(product?.name)} · ${esc(product?.vpCode || product?.code || "")}</p>
<table><tr><th>Added on</th><th>Opening qty</th><th>Rate (purchase cost)</th><th>Value</th></tr>
<tr><td>${esc(fmt(detail?.addedOn))}</td><td class="n">${qty}</td><td class="n">${esc(formatCurrency(row.rate))}</td><td class="n">${esc(formatCurrency(row.amount))}</td></tr></table>
<p>Original purchase cost: <b>${esc(formatCurrency(detail?.originalCost ?? row.rate))}</b> · now: <b>${esc(formatCurrency(detail?.costNow ?? row.rate))}</b></p>
${changes.length ? `<h3>Purchase cost changes</h3><table><tr><th>When</th><th>By</th><th>From</th><th>Old cost</th><th>New cost</th></tr>${rows}</table>` : "<p>The purchase cost was never changed by a price sheet.</p>"}
<script>window.onload=function(){window.print()}</script></body></html>`);
    w.document.close();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Opening stock — {product?.name}</DialogTitle>
          <DialogDescription>The stock the product started with, before the recorded purchases and sales.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2 rounded-xl border bg-slate-50 p-3 sm:grid-cols-4">
            <div><p className="text-[10px] uppercase text-slate-500">Added on</p><p className="font-bold">{fmt(detail?.addedOn)}</p></div>
            <div><p className="text-[10px] uppercase text-slate-500">Opening qty</p><p className="font-bold font-mono">{qty}</p></div>
            <div><p className="text-[10px] uppercase text-slate-500">Rate</p><p className="font-bold font-mono">{formatCurrency(row.rate)}</p></div>
            <div><p className="text-[10px] uppercase text-slate-500">Value</p><p className="font-bold font-mono">{formatCurrency(row.amount)}</p></div>
          </div>
          <p className="text-xs text-slate-600">
            Original purchase cost: <b className="text-emerald-700">{formatCurrency(detail?.originalCost ?? row.rate)}</b> · cost now:{" "}
            <b>{formatCurrency(detail?.costNow ?? row.rate)}</b>
            {product?.vpCode ? <> · VP code <span className="font-mono">{product.vpCode}</span></> : null}
          </p>
          <div>
            <p className="mb-1 text-xs font-black uppercase text-slate-600">Purchase cost changes</p>
            {changes.length === 0 ? (
              <p className="rounded-lg border p-3 text-xs text-slate-500">The purchase cost was never changed by a price sheet.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                    <tr><th className="p-2 text-left">When</th><th className="p-2 text-left">By</th><th className="p-2 text-left">From</th><th className="p-2 text-right">Old cost</th><th className="p-2 text-right">New cost</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {changes.map((c, i) => (
                      <tr key={i} className={c.kind === "restore" ? "bg-emerald-50/50" : ""}>
                        <td className="p-2 whitespace-nowrap">{fmt(c.at)}</td>
                        <td className="p-2">{c.by}</td>
                        <td className="p-2">{c.sheet}</td>
                        <td className="p-2 text-right font-mono">{formatCurrency(c.oldCost)}</td>
                        <td className="p-2 text-right font-mono font-bold">{formatCurrency(c.newCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={print}><Printer className="mr-1.5 h-4 w-4" /> Print</Button>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
