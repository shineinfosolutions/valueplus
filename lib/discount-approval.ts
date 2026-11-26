import mongoose from "mongoose";
import connectToDatabase from "@/lib/db";
import Item from "@/models/Item";
import DiscountApproval from "@/models/DiscountApproval";
import { isOutdoorUnit } from "@/lib/ac-pair";
import { salesPriceOf } from "@/lib/sales-price";

/**
 * Discount approval on estimates and bills.
 *
 * The discount is how far the price offered is below the price the salesman sees (lib/sales-price.ts, owner
 * 2026-11-26: V+NLC + 25%, never above the MRP; the VSP — or the selling price — for a product with no V+NLC). Who may give it:
 *   up to 7%            the salesman himself (no approval)
 *   above 7%, up to 10% the Cashier
 *   above 10%, up to 12% the Store Manager
 *   above 12%           the Admin only
 * A person never needs approval for a band at or below their own role, and may decide requests in those bands
 * (the Manager also decides the Cashier band; the Admin decides everything). An approval is for one person, one
 * product, one price and one customer, and is good for 24 hours (so the estimate and the bill made from it do not
 * ask twice).
 */

import {
  canDecideDiscount,
  exemptFrom,
  tierFor,
  tierRank,
  type DiscountTier,
} from "@/lib/discount-bands";
export * from "@/lib/discount-bands";

const VALID_HOURS = 24;

export interface DiscountLine {
  itemId: string;
  itemName: string;
  brand: string;
  /** The catalog selling price (shown to the approver). The discount is measured from `salesPrice`. */
  sellingPrice: number;
  vsp: number;
  /** The price the discount is measured from (V+NLC + 25%, or the VSP). */
  salesPrice: number;
  purchasePrice: number;
  price: number;
  quantity: number;
  percent: number;
  tier: DiscountTier;
}

/** The tiers a role may decide (for listing its pending requests). */
export const tiersDecidableBy = (role: string): DiscountTier[] =>
  (["cashier", "manager", "admin"] as DiscountTier[]).filter((t) => canDecideDiscount(role, t));

/** The roles to tell about a request of this tier: everyone who can decide it. */
export const decidersOf = (tier: DiscountTier): string[] =>
  ["cashier", "manager", "admin", "superadmin"].filter((r) => canDecideDiscount(r, tier));

export const normKey = (s: any) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Every line priced more than SELF_MAX_PERCENT below the product's VSP, or selling price when it has no VSP (prices are taken from the catalog, never from the form). */
export async function discountedLines(items: any[]): Promise<DiscountLine[]> {
  await connectToDatabase();
  const lines = Array.isArray(items) ? items : [];
  const ids = lines.map((l) => l?.itemId).filter((id) => mongoose.isValidObjectId(id));
  const names = lines.map((l) => String(l?.itemName || l?.name || "").trim()).filter(Boolean);
  if (ids.length + names.length === 0) return [];
  const catalog: any[] = await Item.find({ $or: [{ _id: { $in: ids } }, { name: { $in: names } }] }, { name: 1, brand: 1, sellingPrice: 1, vsp: 1, vNlc: 1, mrp: 1, purchasePrice: 1 }).lean();
  const byId = new Map(catalog.map((c) => [String(c._id), c]));
  const byName = new Map(catalog.map((c) => [normKey(c.name), c]));

  const out: DiscountLine[] = [];
  for (const l of lines) {
    const prod = (mongoose.isValidObjectId(l?.itemId) && byId.get(String(l.itemId))) || byName.get(normKey(l?.itemName || l?.name));
    if (!prod) continue;
    // An AC outdoor unit is billed at ₹1-₹10 and its VSP is the whole AC's: never a discount (the indoor unit
    // carries the set's price and is checked against the set VSP).
    if (isOutdoorUnit(prod)) continue;
    const selling = Number(prod.sellingPrice) || 0;
    const base = salesPriceOf(prod);
    if (base <= 0) continue;
    const price = (Number(l.rate) || 0) - (Number(l.discount) || 0);
    if (price >= base) continue;
    const percent = r2(((base - price) / base) * 100);
    const tier = tierFor(percent);
    if (!tier) continue;
    out.push({
      itemId: String(prod._id),
      itemName: String(prod.name),
      brand: String(prod.brand || ""),
      sellingPrice: selling,
      vsp: Number(prod.vsp) || 0,
      salesPrice: base,
      purchasePrice: Number(prod.purchasePrice) || 0,
      price: r2(price),
      quantity: Number(l.quantity ?? l.qty) || 1,
      percent,
      tier,
    });
  }
  return out;
}

/**
 * Which discounted lines still lack an approval for this person and customer. `covered` holds the lines of a bill
 * that were already approved earlier (the invoice made from it): a line at the same price or higher is covered.
 */
export async function missingApprovals(
  actor: { id: string; role: string },
  customerName: string,
  items: any[],
  covered: any[] = []
): Promise<DiscountLine[]> {
  const lines = (await discountedLines(items)).filter((l) => !exemptFrom(actor.role, l.tier));
  if (lines.length === 0) return [];
  const coveredLines = await discountedLines(covered);
  const since = new Date(Date.now() - VALID_HOURS * 3600 * 1000);
  const approved: any[] = await DiscountApproval.find({ requestedById: actor.id, status: "approved", createdAt: { $gte: since } }).lean();
  const customer = normKey(customerName);
  return lines.filter((l) => {
    if (coveredLines.some((c) => c.itemId === l.itemId && c.price <= l.price + 0.01)) return false;
    return !approved.some(
      (a) =>
        a.itemId === l.itemId &&
        normKey(a.customerName) === customer &&
        a.price <= l.price + 0.01 &&
        tierRank(a.tier) >= tierRank(l.tier)
    );
  });
}
