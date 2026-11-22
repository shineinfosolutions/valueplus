/**
 * Tidying the AC and cooler categories (owner, 2026-11-22): every air conditioner goes under "Air Conditioners" with
 * the sub-category Split AC or Window AC, and "Air Coolers" holds only coolers. Products filed under brand-named
 * categories ("DAIKIN INVERTER SERIES", "LG WINDOW AC", "BAJAJ COOLER", ...) are moved too. Other products (AC
 * stabilisers, AC dummies, washing machines named "ACE ...") are left as they are. No imports: server and tests.
 */

export const AC_CATEGORY = "Air Conditioners";
export const COOLER_CATEGORY = "Air Coolers";

/** Categories whose products are air conditioners (indoor / outdoor units, panels). */
const AC_CATEGORIES = new Set(
  [
    "AIR CONDITIONERS",
    "CARRIER SPLIT AC",
    "DAIKIN INVERTER SERIES",
    "HAIER INVERTER INDOOR UNIT",
    "HAIER INVERTER OUTDOOR UNIT",
    "HAIER WINDOW AC",
    "LG SPLIT AC",
    "LG WINDOW AC",
    "MITSUBHISHI",
    "SAMSUNG INDOOR UNIT",
    "SAMSUNG OUTDOOR UNIT",
    "VOLTAS SPLIT AC",
    "VOLTAS WINDOW AC",
    "WHIRLPOOL SPLIT AC",
  ]
);

/** Categories whose products are air coolers (desert / room coolers and their stands). */
const COOLER_CATEGORIES = new Set(["AIR COOLERS", "AISEN COOLERS", "BAJAJ COOLER", "SYMPHONY COOLER", "VOLTAS COOLER", "HAVELLS WATER COOLER"]);

/** An AC filed under Air Coolers by mistake: "SAC" / inverter / tonnage in the name ("VOLTAS SAC 183INV", "3D COOL PRO 15T 3S INV"). */
const looksLikeAc = (name: string) => /\bSAC\b|\bWAC\b|\d{3}INV|\bINV\b|INVERTER|\b1?\d(\.\d)?T\b/i.test(name);

/** Window AC: "WINDOW" in the category or name, Voltas "WAC", Haier "HWA" / "HWU", LG "TW-". */
const isWindowAc = (category: string, name: string) =>
  /WINDOW/i.test(category) || /WINDOW|\bWAC\b|(^|[\s-])HW[AU]\d|(^|[\s-])TW-/i.test(name);

/** Where a product belongs, or null when it is not an AC or a cooler (left as it is). */
export function acCoolerTarget(item: { category?: any; name?: any }): { category: string; subCategory: string } | null {
  const cat = String(item?.category || "").trim();
  const name = String(item?.name || "");
  const key = cat.toUpperCase();
  if (AC_CATEGORIES.has(key) || (COOLER_CATEGORIES.has(key) && key === "AIR COOLERS" && looksLikeAc(name))) {
    return { category: AC_CATEGORY, subCategory: isWindowAc(cat, name) ? "Window AC" : "Split AC" };
  }
  if (COOLER_CATEGORIES.has(key)) return { category: COOLER_CATEGORY, subCategory: "" };
  return null;
}
