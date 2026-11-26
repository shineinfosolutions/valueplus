// Reading a Bajaj Finance delivery order (lib/do-parser.ts).
import assert from "node:assert/strict";
import { parseDeliveryOrder } from "@/lib/do-parser";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

const bajaj = (lines: string[]) =>
  ["Bajaj Finance Limited", "DELIVERY ORDER", "DO ID : 123456789", "Date : 26/11/2026", ...lines].join("\n");

test("Bajaj: the customer's down payment is the Total Deductions", () => {
  const d = parseDeliveryOrder(
    bajaj(["Y DP from Customer 619 619", "Z Total Deductions 1578 1578", "AA Net Disbursement 10922 10922"])
  )!;
  assert.equal(d.provider, "Bajaj Finance Limited");
  assert.equal(d.totalDeductions, 1578);
  assert.equal(d.downPayment, 1578);
  assert.equal(d.netDisbursement, 10922);
});

test("Bajaj: a DO without Total Deductions keeps the DP from Customer", () => {
  const d = parseDeliveryOrder(bajaj(["Y DP from Customer 619 619"]))!;
  assert.equal(d.downPayment, 619);
});

console.log(`\n${passed} tests passed`);
