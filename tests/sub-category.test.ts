// Sub-categories (lib/sub-category.ts).
import assert from "node:assert/strict";
import { acSubCategoryFor, subCategoriesOf } from "@/lib/sub-category";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("AC fill: window in the name is Window AC, the rest Split AC", () => {
  assert.equal(acSubCategoryFor("A50WMA311(VERA )(AISEN WINDOW 50 , WOODWOOL)"), "Window AC");
  assert.equal(acSubCategoryFor("HWU18TF-EW3BE(HAIER WINDOW AC)"), "Window AC");
  assert.equal(acSubCategoryFor("HSI18N-R3NB-I- HAIER AC"), "Split AC");
});

test("sub-categories of a category by name, active only, sorted", () => {
  const all = [
    { _id: "ac", name: "Air Conditioners", parentId: null },
    { _id: "wm", name: "Washing Machines" },
    { _id: "s1", name: "Window AC", parentId: "ac" },
    { _id: "s2", name: "Split AC", parentId: "ac" },
    { _id: "s3", name: "Old", parentId: "ac", status: "inactive" },
    { _id: "s4", name: "Top Load", parentId: "wm" },
  ];
  assert.deepEqual(subCategoriesOf(all, "air conditioners"), ["Split AC", "Window AC"]);
  assert.deepEqual(subCategoriesOf(all, "Washing Machines"), ["Top Load"]);
  assert.deepEqual(subCategoriesOf(all, "TVs"), []);
});

console.log(`\n${passed} tests passed`);
