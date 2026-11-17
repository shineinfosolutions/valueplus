"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/utils";
import { todayInIndia } from "@/lib/today";
import { BillLink } from "@/components/staff/SalesTargetCard";

/**
 * One person's incentive (owner, 2026-11-18), opened from the Sales Incentives cards: earned, paid and left to pay,
 * the payments made, every bill with the incentive on it, and (Admin) Record payment. A staff member's figures come
 * from GET /api/staff/overview?id= (the same as Staff Directory; lib/staff-incentive.ts); a name on bills that is not
 * a staff member (no user) shows only its bills from this page, with no payment.
 */
export function StaffIncentivePanel({
  name,
  userId,
  isAdmin,
  canSeeAccount,
  fallbackBills,
  onClose,
}: {
  name: string;
  userId: string | null;
  isAdmin: boolean;
  /** May call /api/staff/overview (Admin / Manager). */
  canSeeAccount: boolean;
  /** The bills behind the card on the Incentives page: used when there is no staff account to read. */
  fallbackBills: { invoiceNumber: string; date: string; customerName: string; total: number; incentive: number }[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: detail, isLoading } = useQuery({
    queryKey: ["staff-overview", userId],
    queryFn: async () => {
      const json = await (await fetch(`/api/staff/overview?id=${encodeURIComponent(String(userId))}`)).json();
      if (!json.success) throw new Error(json.error || "Could not load");
      return json.data;
    },
    enabled: !!userId && canSeeAccount,
  });
  const inc = detail?.incentive;
  const bills: any[] = detail?.bills || fallbackBills;

  const [payOpen, setPayOpen] = useState(false);
  const [pay, setPay] = useState({ amount: "", date: todayInIndia(), paymentMode: "Cash", note: "" });
  const payout = useMutation({
    mutationFn: async () => {
      const json = await (
        await fetch("/api/staff/incentive-payout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, amount: Number(pay.amount), date: pay.date, paymentMode: pay.paymentMode, note: pay.note }),
        })
      ).json();
      if (!json.success) throw new Error(json.error || "Could not save");
      return json.data;
    },
    onSuccess: () => {
      toast.success("Incentive payment recorded.");
      setPayOpen(false);
      setPay({ amount: "", date: todayInIndia(), paymentMode: "Cash", note: "" });
      queryClient.invalidateQueries({ queryKey: ["staff-overview"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{name}: incentive</DialogTitle>
            <DialogDescription>
              {!userId
                ? "This name is on bills but is not a staff member, so no payment can be recorded for it."
                : !canSeeAccount
                ? "Your incentive bills. Ask the Admin about payments."
                : "Earned on the bills under this name, what has been paid, and what is left to pay."}
            </DialogDescription>
          </DialogHeader>

          {userId && canSeeAccount && (
            isLoading || !inc ? (
              <p className="text-sm text-slate-500">Loading...</p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border bg-emerald-50 p-3"><p className="text-[10px] font-bold uppercase text-emerald-700">Earned</p><p className="text-lg font-black font-mono text-emerald-800">{formatCurrency(inc.earned)}</p></div>
                  <div className="rounded-xl border bg-blue-50 p-3"><p className="text-[10px] font-bold uppercase text-blue-700">Paid</p><p className="text-lg font-black font-mono text-blue-800">{formatCurrency(inc.received)}</p></div>
                  <div className="rounded-xl border bg-rose-50 p-3"><p className="text-[10px] font-bold uppercase text-rose-700">Left to pay</p><p className="text-lg font-black font-mono text-rose-800">{formatCurrency(inc.balance)}</p></div>
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <p className="text-xs font-black uppercase text-slate-600">Payments made ({detail.payouts.length})</p>
                    {isAdmin && (
                      <Button size="sm" disabled={inc.balance <= 0} onClick={() => setPayOpen(true)} title={inc.balance <= 0 ? "Nothing left to pay" : ""}>
                        Record payment
                      </Button>
                    )}
                  </div>
                  <div className="overflow-hidden rounded-xl border">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50"><tr className="text-left text-[10px] uppercase text-slate-500"><th className="px-3 py-2">Date</th><th className="px-3 py-2">Mode</th><th className="px-3 py-2">Note</th><th className="px-3 py-2 text-right">Amount</th></tr></thead>
                      <tbody className="divide-y">
                        {detail.payouts.length === 0 ? (
                          <tr><td colSpan={4} className="px-3 py-4 text-center text-slate-400">No payment recorded yet{inc.paidInSalary > 0 ? " (some was paid with salary)" : ""}.</td></tr>
                        ) : (
                          detail.payouts.map((p: any) => (
                            <tr key={p._id}>
                              <td className="px-3 py-2 font-mono">{p.date}</td>
                              <td className="px-3 py-2">{p.paymentMode}</td>
                              <td className="px-3 py-2 text-slate-600">{p.note || "—"} <span className="text-slate-400">· by {p.paidBy}</span></td>
                              <td className="px-3 py-2 text-right font-mono font-bold text-blue-700">{formatCurrency(p.amount)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )
          )}

          <div>
            <p className="mb-1.5 mt-2 text-xs font-black uppercase text-slate-600">Bills and the incentive on each ({bills.length})</p>
            <div className="max-h-72 overflow-y-auto rounded-xl border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50"><tr className="text-left text-[10px] uppercase text-slate-500"><th className="px-3 py-2">Date</th><th className="px-3 py-2">Invoice</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2 text-right">Bill</th><th className="px-3 py-2 text-right">Incentive</th></tr></thead>
                <tbody className="divide-y">
                  {bills.length === 0 ? (
                    <tr><td colSpan={5} className="px-3 py-4 text-center text-slate-400">No bills under this name.</td></tr>
                  ) : (
                    bills.map((b: any) => (
                      <tr key={`${b.invoiceNumber}-${b.date}`} className={Number(b.incentive) > 0 ? "bg-emerald-50/40" : ""}>
                        <td className="px-3 py-2 font-mono">{String(b.date || "").slice(0, 10)}</td>
                        <td className="px-3 py-2"><BillLink no={b.invoiceNumber} /></td>
                        <td className="max-w-[160px] truncate px-3 py-2">{b.customerName}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatCurrency(b.total)}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700">{formatCurrency(b.incentive)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Record incentive payment</DialogTitle>
            <DialogDescription>
              {name} · left to pay <b>{formatCurrency(inc?.balance || 0)}</b>. The staff member is told about it, and it is added as an expense.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Amount (₹)</Label>
                <Input type="number" min="0" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} autoFocus />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Date</Label>
                <Input type="date" max={todayInIndia()} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Paid by</Label>
              <select value={pay.paymentMode} onChange={(e) => setPay({ ...pay, paymentMode: e.target.value })} className="h-10 w-full rounded-md border border-slate-300 bg-white px-2 text-sm">
                <option>Cash</option>
                <option>Bank Transfer</option>
                <option>UPI</option>
                <option>With salary</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Note (optional)</Label>
              <Input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayOpen(false)}>Cancel</Button>
            <Button disabled={!(Number(pay.amount) > 0) || payout.isPending} onClick={() => payout.mutate()}>{payout.isPending ? "Saving..." : "Save payment"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
