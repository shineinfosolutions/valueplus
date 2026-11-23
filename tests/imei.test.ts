// A mobile's IMEI on its bill line (lib/imei.ts).
import assert from "node:assert/strict";
import { imeiOf, imeiProblem, imeiText, imeisIn, isValidImei } from "@/lib/imei";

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

test("IMEI check digit; the IMEI in a scanned text", () => {
  assert.equal(isValidImei("868085085041913"), true);
  assert.equal(isValidImei("868085085041914"), false);
  assert.equal(isValidImei("86808508504191"), false);
  assert.equal(imeiOf("IMEI1: 868085085041913"), "868085085041913");
  assert.equal(imeiOf("https://www.realme.com/in/legal/e-waste-management"), "");
  assert.equal(imeiOf("3L365N00NUX00000"), "");
});

console.log(`\n${passed} tests passed`);
