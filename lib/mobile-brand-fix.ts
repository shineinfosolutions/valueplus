/**
 * Mobile phones filed with the brand "MOBILE & ACCESSORIES" (a category name, so the audit showed them as
 * "Unbranded") and a brand-named category (OPPO / REALME / VIVO / SAMSUNG MOBILE) (owner, 2026-11-22): the brand is
 * taken from that category, and the category becomes "Mobiles & Smart Devices" like the other phones, so each brand
 * holds all its models in one place. No imports: server and tests.
 */

export const MOBILE_CATEGORY = "Mobiles & Smart Devices";

const CATEGORY_BRAND: Record<string, string> = {
  OPPO: "OPPO",
  REALME: "REALME",
  VIVO: "VIVO",
  "SAMSUNG MOBILE": "SAMSUNG",
};

const isPlaceholderBrand = (b: any) => {
  const v = String(b || "").trim().toUpperCase();
  return !v || v === "MOBILE & ACCESSORIES" || v === "MOBILE AND ACCESSORIES" || v === "MOBILES & ACCESSORIES";
};

/** The brand and category a phone should have, or null when it needs no change. */
export function mobileBrandFix(item: { brand?: any; category?: any }): { brand: string; category: string } | null {
  const brand = CATEGORY_BRAND[String(item?.category || "").trim().toUpperCase()];
  if (!brand || !isPlaceholderBrand(item?.brand)) return null;
  return { brand, category: MOBILE_CATEGORY };
}
