// AC and cooler categories tidy-up (lib/ac-cooler-fix.ts).
import assert from "node:assert/strict";
import { acCoolerTarget } from "@/lib/ac-cooler-fix";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};
const t = (category: string, name: string) => acCoolerTarget({ category, name });

test("ACs from brand categories go to Air Conditioners with Split / Window", () => {
  assert.deepEqual(t("DAIKIN INVERTER SERIES", "FTKL35XV16WAA (3*1.0T) I/U- DAIKIN"), { category: "Air Conditioners", subCategory: "Split AC" });
  assert.deepEqual(t("LG WINDOW AC", "TW-Q18WUZA.ASLG- LG"), { category: "Air Conditioners", subCategory: "Window AC" });
  assert.deepEqual(t("HAIER WINDOW AC", "HWA18-W3NB-PI- HAIER"), { category: "Air Conditioners", subCategory: "Window AC" });
  assert.deepEqual(t("VOLTAS SPLIT AC", "VOLTAS WAC 185INV ELITE-4011566- VOLTAS"), { category: "Air Conditioners", subCategory: "Window AC" });
  assert.deepEqual(t("Air Conditioners", "HSI18N-R3NB-I- HAIER AC"), { category: "Air Conditioners", subCategory: "Split AC" });
  assert.deepEqual(t("MITSUBHISHI", "FDT71YA-W6 INDOORMITSUBISHI HEAVY"), { category: "Air Conditioners", subCategory: "Split AC" });
});

test("ACs filed under Air Coolers move out; coolers stay / come in", () => {
  assert.deepEqual(t("Air Coolers", "VP0011830 - VOLTAS SAC 183INV"), { category: "Air Conditioners", subCategory: "Split AC" });
  assert.deepEqual(t("Air Coolers", "VP0011320 - 3D COOL PRO 15T 3S INV"), { category: "Air Conditioners", subCategory: "Split AC" });
  assert.deepEqual(t("Aisen Coolers", "A50WMA311(VERA )(AISEN WINDOW 50 , WOODWOOL)"), { category: "Air Coolers", subCategory: "" });
  assert.deepEqual(t("HAVELLS WATER COOLER", "GHRACCAE1851 KOOLMAX 70 DESERT COOLER-HAVELLS"), { category: "Air Coolers", subCategory: "" });
  assert.deepEqual(t("BAJAJ COOLER", "Bajaj Shield Series Mighty 104- BAJAJ ELECTRICALS"), { category: "Air Coolers", subCategory: "" });
});

test("everything else is left alone", () => {
  assert.equal(t("V-GAURD AC STABLIZER", "VG VE 400 (V- GAURD AC STABLIZER)"), null);
  assert.equal(t("HAIER AC DUMMY", "LIVEDMY-GRAV19M5-HAIER"), null);
  assert.equal(t("Washing Machines", "VP0005605 - ACE 7.0 SUP SOAK (GREY)"), null);
});

console.log(`\n${passed} tests passed`);
