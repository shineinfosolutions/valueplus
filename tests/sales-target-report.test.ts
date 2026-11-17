// Sales Targets page numbers (lib/sales-target-report.ts).
import assert from "node:assert/strict";
import { salesTargetReport, targetStart } from "@/lib/sales-target-report";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

const task = { assignedStaff: "Amit Singh", targetBrand: "Haier", targetAmount: 100000, targetQty: 5, assignedDate: "2026-11-14", dueDate: "2026-11-30" };
const bill = (no: string, date: string, items: any[], extra: any = {}) => ({
  invoiceNumber: no, date, type: "tax-invoice", status: "paid", salesExecutive: "AMIT SINGH", items, total: items.reduce((t, i) => t + i.amount, 0), salesExecutiveIncentive: 100, ...extra,
});

test("counting starts on the 1st of the month the target was given in", () => {
  assert.equal(targetStart(task), "2026-11-01");
  assert.equal(targetStart({ ...task, countFrom: "2026-11-05" }), "2026-11-05");
});

test("achieved, remaining, by day, other products, incentive", () => {
  const bills = [
    bill("B1", "2026-11-02", [{ itemName: "HSU-19C- HAIER", quantity: 2, amount: 60000 }, { itemName: "VT 250- V-GUARD", quantity: 1, amount: 19500 }]),
    bill("B2", "2026-11-03", [{ itemName: "HRF-215- HAIER", quantity: 1, amount: 20000 }]),
    bill("B3", "2026-10-31", [{ itemName: "OLD- HAIER", quantity: 1, amount: 99999 }]), // before the start
    bill("B4", "2026-11-04", [{ itemName: "X- HAIER", quantity: 1, amount: 5000 }], { status: "cancelled" }),
    bill("B5", "2026-11-04", [{ itemName: "Y- HAIER", quantity: 1, amount: 5000 }], { salesExecutive: "Saurabh Rai" }),
    bill("B6", "2026-11-04", [{ itemName: "Z- HAIER", quantity: 1, amount: 5000 }], { type: "credit-note" }),
  ];
  const r = salesTargetReport(task, bills, "2026-11-17");
  assert.equal(r.from, "2026-11-01");
  assert.equal(r.to, "2026-11-17");
  assert.deepEqual(r.achieved, { amount: 80000, qty: 3, bills: 2 });
  assert.deepEqual(r.remaining, { amount: 20000, qty: 2 });
  assert.deepEqual(r.percent, { amount: 80, qty: 60 });
  assert.deepEqual(r.byDay, [{ date: "2026-11-02", amount: 60000, qty: 2 }, { date: "2026-11-03", amount: 20000, qty: 1 }]);
  assert.deepEqual(r.other, [{ name: "VT 250- V-GUARD", qty: 1, amount: 19500, bills: ["B1"] }]);
  assert.deepEqual(r.bills.map((b) => [b.invoiceNumber, b.date, b.qty, b.amount]), [["B1", "2026-11-02", 2, 60000], ["B2", "2026-11-03", 1, 20000]]);
  assert.equal(r.incentive, 200);
});

test("nothing left below 0 once the target is passed", () => {
  const r = salesTargetReport({ ...task, targetAmount: 1000, targetQty: 1 }, [bill("B1", "2026-11-02", [{ itemName: "A- HAIER", quantity: 2, amount: 5000 }])], "2026-11-17");
  assert.deepEqual(r.remaining, { amount: 0, qty: 0 });
  assert.equal(r.percent.amount, 500);
});

console.log(`\n${passed} tests passed`);
