// Purchase cost with GST for Profit & Loss (lib/sale-cost.ts costWithGst).
import assert from "node:assert/strict";
import { costWithGst } from "@/lib/sale-cost";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("a price with paise is before GST: GST is added", () => {
  assert.equal(costWithGst(81404.82, {}, { gstRate: 18 }), 96057.69); // the iPhone 17
  assert.equal(costWithGst(24745.76, {}, { gstRate: 18 }), 29200);
  assert.equal(costWithGst(26171.88, {}, { gstRate: 18 }), 30882.82);
});

test("a whole-rupee price is GST included; a product marked so is left alone", () => {
  assert.equal(costWithGst(16060, {}, { gstRate: 18 }), 16060);
  assert.equal(costWithGst(81404.82, {}, { gstRate: 18, purchaseIncludesGst: true }), 81404.82);
});

test("the product's GST rate first, then the line's, then 18%", () => {
  assert.equal(costWithGst(100.5, { gstRate: 5 }, { gstRate: 28 }), 128.64);
  assert.equal(costWithGst(100.5, { gstRate: 5 }, null), 105.53);
  assert.equal(costWithGst(100.5, {}, null), 118.59);
});

console.log(`\n${passed} tests passed`);
