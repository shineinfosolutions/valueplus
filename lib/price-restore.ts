/**
 * Purchase costs changed by price-sheet uploads (owner, 2026-11-18). Until 2026-11-17 the "Update Prices from Sheet"
 * upload also set the product's purchase price from the sheet's V+NLC; the owner wants the cost back to what it was
 * before the first such change. Worked out from the audit log of the uploads (`item.price.import`: each update has
 * the product name, oldCost and newCost). A product that had a real purchase entry after the sheet changed it is
 * left alone: its cost now comes from that bill.
 */
export interface PriceSheetChange {
  at: string; // ISO time of the upload
  by: string;
  sheet: string;
  oldCost: number;
  newCost: number;
}

export interface RestoreCandidate {
  itemId: string;
  name: string;
  currentCost: number;
  originalCost: number;
  firstChangedAt: string;
  changes: PriceSheetChange[];
}

const num = (v: any) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/** Every purchase-cost change by a price sheet, per product name, oldest first. */
export function sheetCostChanges(logs: any[]): Map<string, PriceSheetChange[]> {
  const out = new Map<string, PriceSheetChange[]>();
  const sorted = [...(logs || [])].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  for (const log of sorted) {
    if (log?.action !== "item.price.import") continue;
    for (const u of log?.metadata?.updates || []) {
      const oldCost = num(u?.oldCost);
      const newCost = num(u?.newCost);
      if (!u?.name || !Number.isFinite(newCost) || !Number.isFinite(oldCost)) continue;
      const key = String(u.name).trim();
      const list = out.get(key) || [];
      list.push({ at: new Date(log.createdAt).toISOString(), by: String(log.performedBy || ""), sheet: String(log.entityRef || ""), oldCost, newCost });
      out.set(key, list);
    }
  }
  return out;
}

/**
 * The products whose cost can go back: changed by a sheet, no purchase entry after the first change, and the current
 * cost differs from the original. `purchasesAfter(itemId, name, sinceIso)` says whether a purchase entry exists.
 */
export function restoreCandidates(
  logs: any[],
  items: any[],
  purchasesAfter: (itemId: string, name: string, sinceIso: string) => boolean
): RestoreCandidate[] {
  const changes = sheetCostChanges(logs);
  const out: RestoreCandidate[] = [];
  for (const item of items || []) {
    const name = String(item?.name || "").trim();
    const list = changes.get(name);
    if (!list || list.length === 0) continue;
    const original = list[0].oldCost;
    const current = Number(item.purchasePrice) || 0;
    if (Math.abs(current - original) < 0.005) continue;
    const itemId = String(item._id);
    if (purchasesAfter(itemId, name, list[0].at)) continue;
    out.push({ itemId, name, currentCost: current, originalCost: original, firstChangedAt: list[0].at, changes: list });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
