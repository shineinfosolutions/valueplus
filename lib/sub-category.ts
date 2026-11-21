/**
 * Sub-categories (owner, 2026-11-21): a category can have sub-categories (Category.parentId), e.g. Air Conditioners >
 * Split AC / Window AC; a product may name one (Item.subCategory, optional). No imports: used everywhere.
 */

/** For the one-time fill of the ACs: "WINDOW" in the product name → Window AC, every other AC → Split AC. */
export function acSubCategoryFor(name: any): "Window AC" | "Split AC" {
  return /WINDOW/i.test(String(name || "")) ? "Window AC" : "Split AC";
}

/** The sub-categories of a category, by its name, from the full list (GET /api/categories?all=1). */
export function subCategoriesOf(all: any[], categoryName: string): string[] {
  const parent = (all || []).find((c) => !c.parentId && String(c.name || "").trim().toLowerCase() === String(categoryName || "").trim().toLowerCase());
  if (!parent) return [];
  const id = String(parent._id || parent.id);
  return (all || [])
    .filter((c) => String(c.parentId || "") === id && c.status !== "inactive")
    .map((c) => String(c.name || "").trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}
