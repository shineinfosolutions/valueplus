/**
 * Split ACs (owner, 2026-11-19): an AC is two products, the indoor unit (it carries the whole AC price) and the outdoor
 * unit ("... OU- VOLTAS", priced ₹1). The VSP is the price of the set; price sheets used to put it on the outdoor unit
 * too, so its ₹1 looked like a 100% discount. Here the two are paired by model, so screens show the set
 * ("AC set VSP (Indoor + Outdoor) ₹29,990 · Indoor ₹29,989 · Outdoor ₹1") and the discount check leaves the outdoor
 * unit alone. No imports: used on the server and the screens.
 */

/** Highest selling price an outdoor unit is billed at (they are ₹1–₹10). */
export const OUTDOOR_MAX_PRICE = 10;

/** An AC outdoor unit: "OU" / "OUTDOOR" in the name, priced ₹10 or less. */
export function isOutdoorUnit(item: { name?: any; sellingPrice?: any } | null | undefined): boolean {
  if (!item) return false;
  const name = String(item.name || "").toUpperCase();
  const price = Number(item.sellingPrice) || 0;
  return /(^|[\s.\-_(])(OU|OUTDOOR)(?=$|[\s.\-_)])/.test(name) && price <= OUTDOOR_MAX_PRICE;
}

/**
 * The model of an AC unit without the outdoor mark, the brand ending, a leading "VP0012024 - " and a trailing
 * material code: "VOLTAS SAC 183INV VERTIS ZENITH GOLD-1 OU- VOLTAS" and "VOLTAS SAC 183INV VERTIS ZENITH GOLD-1-4504231-
 * VOLTAS" both give "VOLTASSAC183INVVERTISZENITHGOLD1".
 */
export function acPairKey(name: any): string {
  let s = String(name || "").toUpperCase().trim();
  s = s.replace(/^VP\d{6,8}\s*-\s*/, "");
  s = s.replace(/\s*-\s*[A-Z][A-Z\s]*$/, ""); // "- VOLTAS", "-LG", "- LLOYD"
  s = s.replace(/(^|[\s.\-_(])(OU|OUTDOOR)(?=$|[\s.\-_)])/g, "$1");
  s = s.replace(/-\d{6,8}\b/g, "");
  return s.replace(/[^A-Z0-9]/g, "");
}

export interface AcSet {
  role: "indoor" | "outdoor";
  /** VSP of the whole AC (from the indoor unit, else the outdoor unit's own figure). */
  setVsp: number;
  indoorPrice: number;
  outdoorPrice: number;
  /** The other unit's name, or "" when it is not in the product list. */
  partnerName: string;
}

/** For each indoor / outdoor unit (by id): its AC set. Products that are not split-AC units are not in the map. */
export function buildAcSets(items: any[]): Map<string, AcSet> {
  const out = new Map<string, AcSet>();
  const indoorByKey = new Map<string, any>();
  const outdoors: any[] = [];
  for (const it of items || []) {
    if (isOutdoorUnit(it)) outdoors.push(it);
  }
  if (outdoors.length === 0) return out;
  const wanted = new Set(outdoors.map((o) => acPairKey(o.name)).filter(Boolean));
  for (const it of items || []) {
    if (isOutdoorUnit(it)) continue;
    const k = acPairKey(it.name);
    if (k && wanted.has(k) && (Number(it.sellingPrice) || 0) > OUTDOOR_MAX_PRICE) {
      const prev = indoorByKey.get(k);
      // Two copies of the indoor unit: the one with stock / a VSP.
      if (!prev || (Number(it.currentStock) || 0) > (Number(prev.currentStock) || 0) || (!Number(prev.vsp) && Number(it.vsp))) indoorByKey.set(k, it);
    }
  }
  for (const o of outdoors) {
    const indoor = indoorByKey.get(acPairKey(o.name));
    const outdoorPrice = Number(o.sellingPrice) || 0;
    const setVsp = Number(indoor?.vsp) || Number(o.vsp) || 0;
    const set: AcSet = { role: "outdoor", setVsp, indoorPrice: Math.max(0, setVsp - outdoorPrice), outdoorPrice, partnerName: String(indoor?.name || "") };
    out.set(String(o._id), set);
    if (indoor) out.set(String(indoor._id), { ...set, role: "indoor", partnerName: String(o.name || "") });
  }
  return out;
}
