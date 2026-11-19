// Ashoka Enterprises' own stock on the supplier stock sheet (lib/our-stock-match.ts).
import assert from "node:assert/strict";
import { buildOurStockIndex } from "@/lib/our-stock-match";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

const ours = [
  { name: "AQUAGUARD SURE CHAMP BOOST RO+UV 1X- EUREKA FORBES", vpCode: "VP0013989", currentStock: 2, showroomStock: 2, godownStock: 0 },
  { name: "VP0013552 - AQUAGUARD ENRICH", currentStock: 1, showroomStock: 0, godownStock: 1 },
  { name: "AQUAGUARD ENRICH SENZA ROUVCUALK 2X WQI- EUREKA", supplierCodes: ["VP0013552"], currentStock: 3, showroomStock: 3, godownStock: 0 },
  { name: "HSU-19C-TFW5BN-INV- HAIER", code: "VP-AB1", currentStock: 4, showroomStock: 1, godownStock: 3 },
  { name: "OLD THING", vpCode: "VP0000001", currentStock: 9, status: "inactive" },
];
const ourStockOf = buildOurStockIndex(ours);

test("by VP code", () => {
  assert.deepEqual(ourStockOf({ itemCode: "VP0013989", description: "x" }), { total: 2, showroom: 2, godown: 0, products: [ours[0].name] });
});

test("a VP code written in the name, and a product listed twice: stock added together", () => {
  const r = ourStockOf({ itemCode: "VP0013552", description: "AQUAGUARD ENRICH SENZA" })!;
  assert.equal(r.total, 4);
  assert.equal(r.showroom, 3);
  assert.equal(r.godown, 1);
  assert.equal(r.products.length, 2);
});

test("by model when the VP code is not ours; not found -> null; inactive products ignored", () => {
  assert.equal(ourStockOf({ itemCode: "VP0099999", description: "HSU-19C-TFW5BN-INV HAIER AC" })!.total, 4);
  assert.equal(ourStockOf({ itemCode: "VP0088888", description: "SOMETHING ELSE 123" }), null);
  assert.equal(ourStockOf({ itemCode: "VP0000001", description: "OLD THING" }), null);
});

console.log(`\n${passed} tests passed`);
