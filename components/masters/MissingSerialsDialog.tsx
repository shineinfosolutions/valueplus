"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BarcodeScanner } from "@/components/shared/BarcodeScanner";
import { appPrompt } from "@/components/shared/AppDialogs";
import { imeiOf } from "@/lib/imei";
import type { MissingRow } from "@/lib/missing-serials";

/**
 * Missing serial numbers (owner, 2026-11-25): every product in stock with fewer saved serial / IMEI numbers than
 * pieces, with Scan and Type to add the missing ones right there. A phone takes only its IMEI.
 */
export function MissingSerialsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("all");
  const [category, setCategory] = useState("all");
  const [scanFor, setScanFor] = useState<MissingRow | null>(null);
  const [saving, setSaving] = useState(false);

  const { data: rows = [], isLoading, refetch } = useQuery<MissingRow[]>({
    queryKey: ["missing-serials"],
    enabled: open,
    queryFn: async () => {
      const json = await (await fetch("/api/serial-numbers/missing")).json();
      if (!json.success) throw new Error(json.error || "Could not load the list.");
      return json.data;
    },
  });

  const brands = useMemo(() => [...new Set(rows.map((r) => r.brand).filter(Boolean))].sort(), [rows]);
  const categories = useMemo(
    () => [...new Set(rows.filter((r) => brand === "all" || r.brand === brand).map((r) => r.category).filter(Boolean))].sort(),
    [rows, brand]
  );
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (brand === "all" || r.brand === brand) &&
        (category === "all" || r.category === category) &&
        (!q || `${r.name} ${r.vpCode} ${r.brand} ${r.category}`.toLowerCase().includes(q))
    );
  }, [rows, brand, category, search]);
  const totalMissing = shown.reduce((s, r) => s + r.missing, 0);

  const save = async (row: MissingRow, serials: string[]) => {
    setSaving(true);
    try {
      const json = await (
        await fetch("/api/serial-numbers/missing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ itemId: row.itemId, serials }),
        })
      ).json();
      if (!json.success) {
        toast.error(json.error || "Could not save.");
        return false;
      }
      const added: string[] = json.data?.added || [];
      const refused: string[] = json.data?.refused || [];
      if (added.length) toast.success(`✓ ${added.length} saved to ${row.name}.`);
      for (const r of refused) toast.error(r);
      await refetch();
      queryClient.invalidateQueries({ queryKey: ["all-serial-numbers"] });
      return added.length > 0;
    } catch {
      toast.error("Could not save. Check the connection and try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const typeFor = async (row: MissingRow) => {
    const typed = await appPrompt(
      row.mobile
        ? `Type the IMEI of "${row.name}" (15 digits, IMEI1). Several phones: separate them with commas.`
        : `Type the serial number of "${row.name}". Several pieces: separate them with commas.`
    );
    if (typed === null) return;
    const list = typed.split(/[\n,;]+/).map((t) => t.trim()).filter(Boolean);
    if (!list.length) return;
    await save(row, list);
  };

  const onScanned = async (code: string) => {
    const row = scanFor;
    setScanFor(null);
    if (!row) return;
    const ok = await save(row, [code]);
    // More pieces of the same product still missing: the camera opens again.
    if (ok && row.missing > 1) setTimeout(() => setScanFor({ ...row, missing: row.missing - 1 }), 700);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Missing serial numbers</DialogTitle>
          <DialogDescription>
            Products in stock with fewer saved serial / IMEI numbers than pieces. Scan or type the missing ones.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search product or VP code..." className="h-8 w-56 text-xs" />
            <select value={brand} onChange={(e) => { setBrand(e.target.value); setCategory("all"); }} className="h-8 rounded-md border px-2 text-xs">
              <option value="all">All brands</option>
              {brands.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 rounded-md border px-2 text-xs">
              <option value="all">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <span className="text-xs font-bold text-slate-600">
              {shown.length} products · {totalMissing} serial numbers missing
            </span>
          </div>

          <div className="max-h-[60vh] overflow-auto rounded-xl border">
            <table className="w-full min-w-[620px] text-xs">
              <thead className="sticky top-0 bg-slate-100 text-left font-bold uppercase text-slate-700">
                <tr>
                  <th className="p-2">Product</th>
                  <th className="p-2 text-center">Stock</th>
                  <th className="p-2 text-center">Saved</th>
                  <th className="p-2 text-center">Missing</th>
                  <th className="p-2 text-right">Add</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {isLoading && (
                  <tr><td colSpan={5} className="p-4 text-center text-slate-500">Loading...</td></tr>
                )}
                {!isLoading && shown.length === 0 && (
                  <tr><td colSpan={5} className="p-4 text-center text-emerald-700 font-bold">✓ Every product here has its serial numbers.</td></tr>
                )}
                {shown.map((r) => (
                  <tr key={r.itemId}>
                    <td className="p-2">
                      <p className="font-bold text-slate-800">{r.name}</p>
                      <span className="text-[10px] text-slate-500">{r.brand} · {r.category} · VP {r.vpCode}{r.mobile ? " · IMEI" : ""}</span>
                    </td>
                    <td className="p-2 text-center font-mono font-bold">{r.stock}</td>
                    <td className="p-2 text-center font-mono">{r.saved}</td>
                    <td className="p-2 text-center font-mono font-black text-rose-600">{r.missing}</td>
                    <td className="p-2 text-right whitespace-nowrap">
                      <Button size="sm" disabled={saving} onClick={() => setScanFor(r)} className="h-7 bg-sky-600 text-[11px] text-white hover:bg-sky-700">📦 Scan</Button>{" "}
                      <Button size="sm" variant="outline" disabled={saving} onClick={() => typeFor(r)} className="h-7 text-[11px]">⌨️ Type</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <BarcodeScanner
          open={!!scanFor}
          onClose={() => setScanFor(null)}
          onScan={(code) => void onScanned(code)}
          title={scanFor ? `${scanFor.mobile ? "Scan the IMEI" : "Scan the serial number"}: ${scanFor.name}` : ""}
          accept={(code) => (scanFor?.mobile && !imeiOf(code) ? "Scan the IMEI barcode (IMEI1: 86…)." : true)}
          onTypeInstead={scanFor ? () => { const r = scanFor; setScanFor(null); void typeFor(r); } : undefined}
        />
      </DialogContent>
    </Dialog>
  );
}
