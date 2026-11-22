// Goods leaving the store with money due need the Admin's approval (lib/store-exit-due.ts).
import assert from "node:assert/strict";
import { amountStatusText, customerDue, dueBlocked } from "@/lib/store-exit-due";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("customer due; a finance bill's balance does not count", () => {
  assert.equal(customerDue({ balanceAmount: 2000, paymentMode: "Cash" }), 2000);
  assert.equal(customerDue({ balanceAmount: 0 }), 0);
  assert.equal(customerDue({ balanceAmount: 15000, financeProvider: "Bajaj Finance" }), 0);
});

test("blocked until the Admin approves at least the due", () => {
  assert.equal(dueBlocked({ balanceAmount: 2000 }), true);
  assert.equal(dueBlocked({ balanceAmount: 2000, storeExit: { dueApproval: { status: "pending", amount: 2000 } } }), true);
  assert.equal(dueBlocked({ balanceAmount: 2000, storeExit: { dueApproval: { status: "approved", amount: 2000 } } }), false);
  assert.equal(dueBlocked({ balanceAmount: 3000, storeExit: { dueApproval: { status: "approved", amount: 2000 } } }), true);
  assert.equal(dueBlocked({ balanceAmount: 0 }), false);
});

test("amount status text", () => {
  assert.equal(amountStatusText(0), "Full paid");
  assert.equal(amountStatusText(2000, { status: "approved", amount: 2000, decidedBy: "Shiva Rai" }), "Due ₹2,000 (approved by Shiva Rai)");
});

console.log(`\n${passed} tests passed`);
