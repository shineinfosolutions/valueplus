/**
 * A product with no stock in the system at the audit and none found is shown as "Sold" in the audit report and
 * sheet instead of 0 (owner, 2026-11-21); it is not shown while counting. No imports.
 */
export const isSoldLine = (i: { expectedStock?: any; physicalStock?: any } | null | undefined) =>
  (Number(i?.expectedStock) || 0) <= 0 && (Number(i?.physicalStock) || 0) <= 0;
