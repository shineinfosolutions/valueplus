"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calculator } from "lucide-react";
import { TIER_LABEL, SELF_MAX_PERCENT, exemptFrom, roleRank, tierFor } from "@/lib/discount-bands";
import { lineIncentive, liveRulesOf, todayIST } from "@/lib/incentive-rules";
import { formatCurrency } from "@/lib/utils";
import { isOutdoorUnit } from "@/lib/ac-pair";
import { salesPriceOf } from "@/lib/sales-price";

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Every whole % from 2 to 15, in order; coloured by who must approve it (see chipTone). */
const CHIPS = Array.from({ length: 14 }, (_, i) => i + 2);

/** The salesman's own range stays plain; the Cashier's range is orange; the Store Manager's and the Admin's are red. */
const chipTone = (percent: number) => {
  const t = tierFor(percent);
  if (!t) return "border-slate-300 text-slate-700 hover:bg-slate-50";
  if (t === "cashier") return "border-orange-400 bg-orange-50 text-orange-700 hover:bg-orange-100";
  return "border-red-400 bg-red-50 text-red-700 hover:bg-red-100";
};

/**
 * The salesman sets the price he will offer, as a discount % or a price, from the product's selling price. It says who
 * has to approve that discount (him up to 7%, the Cashier up to 10%, the Store Manager up to 12%, the Admin above), lets him
 * send the request, and shows the incentive he earns on a piece at that price when the product has one running.
 *
 * For the salesman, a discount above his own limit (more than 7%) shows no amount until it is approved: the price
 * (when he picked a %) or the % (when he typed a price) stays hidden. Tapping such a % chip sends the approval request
 * at once to whoever decides that band, for the customer named above the chips.
 */
export function PriceAndIncentive({ item, role }: { item: any; role: string }) {
  // The calculator works from the price the salesman sees (owner, 2026-11-26): V+NLC + 25% (never above the MRP),
  // else the VSP, else the selling price. The server sends it as `salesPrice` (the salesman never gets the V+NLC).
  const selling = Number(item?.salesPrice) || salesPriceOf(item);
  const [percentText, setPercentText] = useState("");
  const [priceText, setPriceText] = useState("");
  const [customer, setCustomer] = useState("");
  const [sending, setSending] = useState(false);
  const [request, setRequest] = useState<{ id: string; status: string; price: number; tier: string; askedPrice?: number } | null>(null);
  const timer = useRef<any>(null);
  // Which box the salesman filled last; the other one is the figure hidden until approval.
  const [lastEdit, setLastEdit] = useState<"percent" | "price">("percent");
  const isSalesman = roleRank(role) === 0;

  // A different product: start again.
  useEffect(() => {
    setPercentText("");
    setPriceText("");
    setRequest(null);
  }, [item?._id]);

  const price = priceText !== "" ? Number(priceText) || 0 : selling;
  const effectivePercent = selling > 0 ? r2(Math.max(0, ((selling - price) / selling) * 100)) : 0;
  const tier = tierFor(effectivePercent);
  const needsApproval = !!tier && !exemptFrom(role, tier);
  const overList = selling > 0 && price > selling;

  const setByPercent = (v: string) => {
    setLastEdit("percent");
    setPercentText(v);
    const p = Math.max(0, Math.min(100, Number(v) || 0));
    setPriceText(v === "" ? "" : String(r2(selling * (1 - p / 100))));
    setRequest(null);
  };
  const setByPrice = (v: string) => {
    setLastEdit("price");
    setPriceText(v);
    const pr = Number(v) || 0;
    setPercentText(v === "" || selling <= 0 ? "" : String(r2(Math.max(0, ((selling - pr) / selling) * 100))));
    setRequest(null);
  };

  const gstRate = Number(item?.gstRate) || 0;
  const rules = useMemo(() => liveRulesOf(item, todayIST()), [item]);
  const earned = rules.length ? lineIncentive(rules, { rate: price, qty: 1, gstRate }, todayIST()) : 0;
  // Rules that need a higher price than this one: what the salesman would earn by holding the price.
  const missed = rules.filter((r) => (r.minPrice || 0) > price + 0.005);

  const send = async (atPrice: number = price) => {
    if (!customer.trim()) {
      toast.error("Enter the customer's name first.");
      return;
    }
    setSending(true);
    try {
      const res = await (
        await fetch("/api/discount-approvals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ context: "estimate", customerName: customer.trim(), lines: [{ itemId: item._id, name: item.name, rate: atPrice, discount: 0, quantity: 1 }] }),
        })
      ).json();
      if (!res.success) {
        toast.error(res.error || "Could not send the request.");
        return;
      }
      const doc = res.data?.[0];
      if (!doc) {
        // The server found no discount that needs approval at this price: say so, and show the price.
        setRequest({ id: "", status: "approved", price: atPrice, tier: "" });
        toast.info("No approval is needed at this price.");
        return;
      }
      if (doc) {
        setRequest({ id: String(doc._id), status: doc.status, price: atPrice, tier: doc.tier });
        toast.success(`Sent to ${TIER_LABEL[doc.tier as keyof typeof TIER_LABEL] || "the approver"} for approval.`);
      }
    } catch {
      toast.error("Could not send the request. Check the connection and try again.");
    } finally {
      setSending(false);
    }
  };

  // While the request is waiting, ask for its answer every few seconds.
  useEffect(() => {
    clearInterval(timer.current);
    if (!request || request.status !== "pending") return;
    timer.current = setInterval(async () => {
      try {
        const res = await (await fetch(`/api/discount-approvals?ids=${request.id}`)).json();
        const row = res.data?.[0];
        if (row && row.status !== "pending") {
          const approved = Number(row.price) || 0;
          // Approved at another price than asked: that price becomes the one on screen.
          if (row.status === "approved" && approved > 0 && Math.abs(approved - request.price) >= 0.01) {
            setLastEdit("price");
            setPriceText(String(approved));
            setPercentText(selling > 0 ? String(r2(Math.max(0, ((selling - approved) / selling) * 100))) : "");
            setRequest((r) => (r ? { ...r, status: row.status, price: approved, askedPrice: r.price } : r));
          } else {
            setRequest((r) => (r ? { ...r, status: row.status } : r));
          }
        }
      } catch {
        /* try again on the next tick */
      }
    }, 5000);
    return () => clearInterval(timer.current);
  }, [request]);

  // AC outdoor unit: billed at ₹1-₹10 with the indoor unit; its price is never discounted (the VSP is the indoor + outdoor set).
  if (isOutdoorUnit(item)) {
    return (
      <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-2 text-xs text-sky-800">
        <b>AC outdoor unit: {formatCurrency(Number(item.sellingPrice) || 0)}.</b> It is billed with its indoor unit; set the discount on the indoor unit (its VSP is the whole AC set).
      </div>
    );
  }
  if (selling <= 0) return null;

  const samePrice = !!request && Math.abs(request.price - price) < 0.01;
  // Salesman, above his limit, not yet approved at this price: no amount on screen.
  const hideAmount = isSalesman && needsApproval && !overList && !(samePrice && request!.status === "approved");
  const hidePrice = hideAmount && lastEdit === "percent";
  const hidePercent = hideAmount && lastEdit === "price";

  // A % chip: below the salesman's limit it only fills the boxes; above it, the request goes out straight away.
  const pickChip = (c: number) => {
    setByPercent(String(c));
    const t = tierFor(c);
    if (!isSalesman || !t || exemptFrom(role, t)) return;
    if (!customer.trim()) {
      toast.error("Enter the customer's name first, then tap the %.");
      return;
    }
    void send(r2(selling * (1 - c / 100)));
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3">
      <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-slate-600">
        <Calculator className="h-3.5 w-3.5" /> Set your selling price
      </p>
      {isSalesman && (
        <Input placeholder="Customer name (needed for discounts above your limit)" value={customer} onChange={(e) => setCustomer(e.target.value)} />
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] font-semibold text-slate-500">
          Discount %
          <Input
            inputMode="decimal"
            value={hidePercent ? "" : percentText}
            placeholder={hidePercent ? "After approval" : "0"}
            onChange={(e) => setByPercent(e.target.value.replace(/[^0-9.]/g, ""))}
          />
        </label>
        <label className="text-[11px] font-semibold text-slate-500">
          Price (₹) per piece
          <Input
            inputMode="decimal"
            value={hidePrice ? "" : priceText}
            placeholder={hidePrice ? "After approval" : undefined}
            onChange={(e) => setByPrice(e.target.value.replace(/[^0-9.]/g, ""))}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {CHIPS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => pickChip(c)}
            title={tierFor(c) ? `Needs approval from ${TIER_LABEL[tierFor(c)!]}` : "You can give this yourself"}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${chipTone(c)} ${!hidePercent && Number(percentText) === c ? "ring-2 ring-offset-1 ring-[#30539C]" : ""}`}
          >
            {c}%
          </button>
        ))}
        <button type="button" onClick={() => { setPercentText(""); setPriceText(""); setRequest(null); }} className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-50">
          Reset
        </button>
      </div>
      <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] font-semibold text-slate-500">
        <span>Up to {SELF_MAX_PERCENT}%: you</span>
        <span className="text-orange-700">Orange: Cashier</span>
        <span className="text-red-700">Red: Manager / Admin</span>
      </p>

      {overList ? (
        <p className="text-xs font-bold text-amber-700">This price is above the price list ({formatCurrency(selling)}).</p>
      ) : (
        <div className="space-y-1 rounded-md bg-slate-50 p-2 text-xs">
          <p className="font-bold text-slate-800">
            {hidePrice
              ? `${effectivePercent}% off · price shown after approval`
              : hidePercent
              ? `${formatCurrency(price)} per piece · discount shown after approval`
              : `${formatCurrency(price)} per piece${effectivePercent > 0 ? ` · ${effectivePercent}% off` : ""}`}
          </p>
          {!tier ? (
            <p className="font-semibold text-emerald-700">✓ You can give this yourself{effectivePercent > 0 ? ` (up to ${SELF_MAX_PERCENT}%)` : ""}.</p>
          ) : needsApproval ? (
            <p className="font-semibold text-amber-700">Needs approval from {TIER_LABEL[tier]}.</p>
          ) : (
            <p className="font-semibold text-emerald-700">✓ Within your limit.</p>
          )}
        </div>
      )}

      {(needsApproval || (samePrice && request!.status === "approved")) && !overList && (
        <div className="space-y-1.5">
          {samePrice && request!.status === "pending" ? (
            <p className="text-xs font-bold text-[#30539C]">Waiting for {TIER_LABEL[request!.tier as keyof typeof TIER_LABEL] || "approval"}...</p>
          ) : samePrice && request!.status === "approved" ? (
            <p className="text-xs font-bold text-emerald-700">
              ✓ Approved: {formatCurrency(price)} per piece
              {request!.askedPrice ? ` (you asked ${formatCurrency(request!.askedPrice)})` : ""}. Valid for 24 hours for this customer, at this price or higher.
            </p>
          ) : samePrice && request!.status === "rejected" ? (
            <p className="text-xs font-bold text-red-600">✗ Not approved. Try a smaller discount.</p>
          ) : (
            <>
              {!isSalesman && <Input placeholder="Customer name" value={customer} onChange={(e) => setCustomer(e.target.value)} />}
              <Button size="sm" className="w-full" disabled={sending} onClick={() => send()}>
                {sending ? "Sending..." : `Send for approval to ${TIER_LABEL[tier!]}`}
              </Button>
            </>
          )}
        </div>
      )}

      {rules.length > 0 && !overList && (
        <div className="space-y-0.5 rounded-md border border-emerald-200 bg-emerald-50/70 p-2 text-xs">
          <p className="font-black text-emerald-800">Your incentive at this price: {formatCurrency(earned)} per piece</p>
          {missed.map((r, i) => (
            <p key={i} className="text-[11px] text-emerald-900">
              Sell at {formatCurrency(r.minPrice || 0)} or more to earn {r.type === "percentage" ? `${r.value}%` : formatCurrency(r.value)} more.
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
