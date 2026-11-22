// Phones with the brand "MOBILE & ACCESSORIES" (lib/mobile-brand-fix.ts).
import assert from "node:assert/strict";
import { mobileBrandFix } from "@/lib/mobile-brand-fix";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("brand from the category, category Mobiles & Smart Devices", () => {
  assert.deepEqual(mobileBrandFix({ brand: "MOBILE & ACCESSORIES", category: "REALME" }), { brand: "REALME", category: "Mobiles & Smart Devices" });
  assert.deepEqual(mobileBrandFix({ brand: "MOBILE & ACCESSORIES", category: "SAMSUNG MOBILE" }), { brand: "SAMSUNG", category: "Mobiles & Smart Devices" });
  assert.deepEqual(mobileBrandFix({ brand: "", category: "VIVO" }), { brand: "VIVO", category: "Mobiles & Smart Devices" });
});

test("phones that already have a brand, and other products, are left alone", () => {
  assert.equal(mobileBrandFix({ brand: "REALME", category: "Mobiles & Smart Devices" }), null);
  assert.equal(mobileBrandFix({ brand: "HAIER", category: "Mobiles & Smart Devices" }), null);
  assert.equal(mobileBrandFix({ brand: "MOBILE & ACCESSORIES", category: "Washing Machines" }), null);
});

console.log(`\n${passed} tests passed`);
