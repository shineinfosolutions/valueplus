// Purchase costs changed by price sheets (lib/price-restore.ts).
import assert from "node:assert/strict";
import { restoreCandidates, sheetCostChanges } from "@/lib/price-restore";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};
const log = (at: string, by: string, sheet: string, updates: any[]) => ({ action: "item.price.import", createdAt: at, performedBy: by, entityRef: sheet, metadata: { updates } });
const logs = [
  log("2026-11-17T07:24:30.103Z", "Admin User", "Cooler May_26", [{ name: "AISEN A90DMH810 (GURU MANNUAL)", oldCost: 11270, newCost: 11500 }]),
  log("2026-11-14T06:00:49.206Z", "Jitendra Singh", "Cooler May_26", [
    { name: "AISEN A90DMH810 (GURU MANNUAL)", oldCost: 8898.31, newCost: 11270 },
    { name: "VSP ONLY", oldCost: 100, newCost: null },
    { name: "BOUGHT LATER", oldCost: 500, newCost: 600 },
  ]),
];

test("changes per product, oldest first; a VSP-only update is not a cost change", () => {
  const m = sheetCostChanges(logs);
  assert.deepEqual(m.get("AISEN A90DMH810 (GURU MANNUAL)")!.map((c) => [c.oldCost, c.newCost, c.by]), [[8898.31, 11270, "Jitendra Singh"], [11270, 11500, "Admin User"]]);
  assert.equal(m.has("VSP ONLY"), false);
});

test("back to the cost before the first sheet; skipped after a purchase entry or when already the same", () => {
  const items = [
    { _id: "a", name: "AISEN A90DMH810 (GURU MANNUAL)", purchasePrice: 11500 },
    { _id: "b", name: "BOUGHT LATER", purchasePrice: 650 },
    { _id: "c", name: "UNTOUCHED", purchasePrice: 10 },
  ];
  const r = restoreCandidates(logs, items, (id) => id === "b");
  assert.equal(r.length, 1);
  assert.equal(r[0].itemId, "a");
  assert.equal(r[0].originalCost, 8898.31);
  assert.equal(r[0].currentCost, 11500);
  assert.equal(restoreCandidates(logs, [{ _id: "a", name: "AISEN A90DMH810 (GURU MANNUAL)", purchasePrice: 8898.31 }], () => false).length, 0);
});

console.log(`\n${passed} tests passed`);
