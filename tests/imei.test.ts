// A mobile's IMEI on its bill line (lib/imei.ts).
import assert from "node:assert/strict";
import { imeiProblem, imeiText, imeisIn } from "@/lib/imei";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("15-digit IMEIs are read from typed or scanned text", () => {
  assert.deepEqual(imeisIn("IMEI1: 868372071234567 / IMEI2:868372071234575"), ["868372071234567", "868372071234575"]);
  assert.deepEqual(imeisIn("8683720712345678"), []); // 16 digits: not an IMEI
  assert.deepEqual(imeisIn("868372071234567, 868372071234567"), ["868372071234567"]);
  assert.equal(imeiText(" 868372071234567  868372071234575 "), "868372071234567, 868372071234575");
});

test("one IMEI per phone, none twice on the bill", () => {
  assert.match(imeiProblem({ name: "VIVO Y29", qty: 1, imei: "" }), /Enter the IMEI/);
  assert.match(imeiProblem({ name: "VIVO Y29", qty: 2, imei: "868372071234567" }), /needs 2 IMEI/);
  assert.equal(imeiProblem({ name: "VIVO Y29", qty: 1, imei: "868372071234567" }), "");
  assert.match(imeiProblem({ name: "VIVO Y29", qty: 1, imei: "868372071234567" }, ["868372071234567"]), /twice/);
});

console.log(`\n${passed} tests passed`);
