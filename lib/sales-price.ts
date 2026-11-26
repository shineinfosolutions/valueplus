/**
 * The price the salesman sees and discounts from (owner, 2026-11-26): the brand sheet's V+NLC + 25%, rounded to the
 * rupee and never above the MRP. A product with no V+NLC yet keeps the VSP (the selling price when it has no VSP).
 * The discount approval is measured from this same price (lib/discount-approval.ts). No imports: used everywhere.
 */
export const SALES_MARKUP_PERCENT = 25;

export function salesPriceOf(item: { vNlc?: any; mrp?: any; vsp?: any; sellingPrice?: any } | null | undefined): number {
  const vNlc = Number(item?.vNlc) || 0;
  if (vNlc > 0) {
    const price = Math.round(vNlc * (1 + SALES_MARKUP_PERCENT / 100));
    const mrp = Number(item?.mrp) || 0;
    return mrp > 0 && price > mrp ? Math.round(mrp) : price;
  }
  return Number(item?.vsp) || Number(item?.sellingPrice) || 0;
}

/** Whether the salesman's price comes from the V+NLC (else it is the VSP / selling price). */
export const salesPriceFromVnlc = (item: { vNlc?: any } | null | undefined) => (Number(item?.vNlc) || 0) > 0;
