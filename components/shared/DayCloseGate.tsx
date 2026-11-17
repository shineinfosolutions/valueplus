"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ME_SUMMARY_KEY, useMeSummary } from "@/components/shared/useMeSummary";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Lock, Moon, X } from "lucide-react";
import { CASH_NOTE_VALUES, denominationTotal } from "@/lib/cashDenominations";
import { hasCashierDuties } from "@/lib/cashier-duty";

// Sales/billing + the cash register itself are genuinely blocked — no way
// through — until the pending day is closed. Everything else (purchase,
// inventory, reports, etc.) stays usable so the business doesn't grind to a
// halt over a missed night audit; the reminder toast still follows the user
// everywhere so the block itself doesn't come as a surprise.
const BLOCKED_PREFIXES = ["/sales", "/banking/accounts"];
const NAG_INTERVAL_MS = 2 * 60 * 1000;

// The nightly cash count is the job of whoever handles the drawer and the books.
// Everyone else — admin, manager, salesmen, HR, godown, drivers — is neither
// reminded nor locked out by it.
const AUDIT_ROLES = ["cashier", "accounts"];

const emptyCounts = () => Object.fromEntries(CASH_NOTE_VALUES.map((v) => [String(v), ""])) as Record<string, string>;

export function DayCloseGate() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  // One count per note. Left blank until filled in, so a note that was simply
  // skipped is not silently treated as "none in the drawer".
  const [noteCounts, setNoteCounts] = useState<Record<string, string>>(emptyCounts);
  const [coinsAmount, setCoinsAmount] = useState("");
  const [notes, setNotes] = useState("");
  const lastToastedDate = useRef<string | null>(null);

  const userRole = ((session?.user as any)?.role || "").toLowerCase();
  const isAuditRole = AUDIT_ROLES.includes(userRole) || hasCashierDuties(userRole, (session?.user as any)?.designation);

  // Whether a count is pending comes with the shared "my status" query (GET /api/me/summary), which
  // refreshes when a day is closed (/api/day-close) — no call of its own on every page.
  // A failed check (null) keeps the last known answer, so a network blip never lifts the lock.
  const { data: summary } = useMeSummary();
  const lastKnownPending = useRef<string | null>(null);
  if (summary?.dayClose) lastKnownPending.current = summary.dayClose.pendingDate || null;

  const pendingDate = isAuditRole ? lastKnownPending.current : null;
  // From 8:30 PM, with nothing past pending: today's own cash audit can be done now (optional, locks nothing).
  const tonightDate = isAuditRole && !pendingDate ? summary?.dayClose?.tonightDate || null : null;
  const [tonightOpen, setTonightOpen] = useState(false);
  // Opened from the reminder (?cashAudit=tonight) or from a refused checkout ("open-tonight-cash-audit" event).
  useEffect(() => {
    if (!tonightDate) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("cashAudit") === "tonight") {
      setTonightOpen(true);
      params.delete("cashAudit");
      const q = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (q ? `?${q}` : ""));
    }
    const open = () => setTonightOpen(true);
    window.addEventListener("open-tonight-cash-audit", open);
    return () => window.removeEventListener("open-tonight-cash-audit", open);
  }, [tonightDate]);
  // Matched as a whole path segment: a bare startsWith("/sales") also caught the
  // /salesman panel URL and locked the salesman's home screen.
  const isBlockedRoute = BLOCKED_PREFIXES.some((p) => pathname === p || pathname?.startsWith(`${p}/`));
  // No dismiss, no close button — the only way off this screen is actually
  // submitting the audit. Cancelling out of it is not an option by design:
  // the cashier cannot start the next day's billing without it.
  const showBlock = !!pendingDate && isBlockedRoute;

  // Keeps nagging on its own timer everywhere else in the app too, not just
  // on the blocked pages, so the pending audit never goes unnoticed.
  useEffect(() => {
    if (!pendingDate) return;

    if (lastToastedDate.current !== pendingDate) {
      lastToastedDate.current = pendingDate;
      toast.warning(`The cash audit (Day-Close) for ${pendingDate} has not been done yet.`, { duration: 8000 });
    }

    const interval = setInterval(() => {
      toast.warning(`The cash audit for ${pendingDate} is still pending — Sales and Cash pages are locked.`, { duration: 6000 });
    }, NAG_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [pendingDate]);

  const denominations = CASH_NOTE_VALUES.map((value) => ({
    value,
    count: Math.max(0, Math.floor(Number(noteCounts[String(value)]) || 0)),
  }));
  const countedTotal = denominationTotal(denominations, Number(coinsAmount) || 0);
  const missingNotes = CASH_NOTE_VALUES.filter((value) => noteCounts[String(value)].trim() === "");

  const closeMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/day-close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          denominations,
          coinsAmount: Number(coinsAmount) || 0,
          countedCash: countedTotal,
          notes,
          closedBy: session?.user?.name || "Admin / Cashier",
          closedByRole: userRole,
          // Tonight's own audit (only used when no past day is pending).
          ...(showBlock ? {} : { tonight: true }),
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      return json.data;
    },
    onSuccess: () => {
      toast.success(showBlock ? "Day-close recorded. Sales and Cash pages are unlocked." : "Tonight's cash audit recorded.");
      setTonightOpen(false);
      setNoteCounts(emptyCounts());
      setCoinsAmount("");
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["day-close-status"] });
      queryClient.invalidateQueries({ queryKey: [ME_SUMMARY_KEY] });
    },
    onError: (err: any) => toast.error(err.message || "Day-close failed"),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (missingNotes.length > 0) {
      toast.error(`Enter the number of ₹${missingNotes.join(", ₹")} notes. Use 0 if there are none.`);
      return;
    }
    if (Object.values(noteCounts).some((v) => Number(v) < 0) || Number(coinsAmount) < 0) {
      toast.error("Note counts and coins cannot be negative.");
      return;
    }
    closeMutation.mutate();
  };

  if (!showBlock && !tonightDate) return null;

  // Tonight's audit, not opened: a small button at the bottom of the screen.
  if (!showBlock && !tonightOpen) {
    return (
      <button
        type="button"
        onClick={() => setTonightOpen(true)}
        className="fixed bottom-20 right-4 z-[90] flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-slate-800 sm:bottom-6"
      >
        <Moon className="h-4 w-4" /> Do tonight&apos;s cash audit
      </button>
    );
  }

  return (
    <div className={`fixed inset-0 z-[100] flex items-center justify-center p-4 overflow-y-auto ${showBlock ? "bg-white" : "bg-black/50"}`}>
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-5 sm:p-6 my-auto">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
            {showBlock ? <Lock className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-black text-slate-900">
              {showBlock ? `Daily Cash Audit Pending — ${pendingDate}` : `Tonight's Cash Audit — ${tonightDate}`}
            </h2>
            <p className="text-xs text-slate-500">
              {showBlock
                ? "Sales, Billing and the Cash Register stay locked here until the previous day's audit is submitted."
                : "Count today's cash before you check out. Cashiers cannot check out until it is done."}
            </p>
          </div>
          {!showBlock && (
            <button type="button" aria-label="Close" onClick={() => setTonightOpen(false)} className="shrink-0 rounded-full p-1.5 text-slate-500 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>Count the cash in the drawer, note by note</Label>
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
              {CASH_NOTE_VALUES.map((value, idx) => {
                const count = Math.max(0, Math.floor(Number(noteCounts[String(value)]) || 0));
                return (
                  <div key={value} className="flex items-center gap-2 px-3 py-2">
                    <span className="w-14 text-sm font-black text-slate-800 font-mono">₹{value}</span>
                    <span className="text-xs text-slate-400">x</span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="1"
                      aria-label={`Number of ₹${value} notes`}
                      placeholder="No. of notes"
                      value={noteCounts[String(value)]}
                      onChange={(e) => setNoteCounts((c) => ({ ...c, [String(value)]: e.target.value }))}
                      className="h-9 flex-1 min-w-0 text-sm font-bold"
                      autoFocus={idx === 0}
                      required
                    />
                    <span className="w-24 text-right text-sm font-mono font-bold text-slate-700">
                      ₹{(value * count).toLocaleString("en-IN")}
                    </span>
                  </div>
                );
              })}
              <div className="flex items-center gap-2 px-3 py-2">
                <span className="w-14 text-sm font-black text-slate-800">Coins</span>
                <span className="text-xs text-slate-400">₹</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  aria-label="Total value of coins"
                  placeholder="Total coins (optional)"
                  value={coinsAmount}
                  onChange={(e) => setCoinsAmount(e.target.value)}
                  className="h-9 flex-1 min-w-0 text-sm font-bold"
                />
                <span className="w-24 text-right text-sm font-mono font-bold text-slate-700">
                  ₹{(Number(coinsAmount) || 0).toLocaleString("en-IN")}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-slate-900 text-white px-4 py-3">
              <span className="text-xs font-bold uppercase tracking-wide">Total Counted Cash</span>
              <span className="text-lg font-black font-mono">₹{countedTotal.toLocaleString("en-IN")}</span>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="notes">Notes (optional)</Label>
            <Textarea
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Write any discrepancy or note here"
              rows={2}
            />
          </div>
          <Button type="submit" className="w-full" disabled={closeMutation.isPending}>
            {closeMutation.isPending ? "Submitting..." : showBlock ? "Submit Day-Close & Unlock" : "Submit tonight's cash audit"}
          </Button>
        </form>
      </div>
    </div>
  );
}
