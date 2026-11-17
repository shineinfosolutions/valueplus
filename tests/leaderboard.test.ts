// Staff Leaderboard counting (lib/leaderboard.ts).
import assert from "node:assert/strict";
import { leaderboardRows, NO_SALESMAN } from "@/lib/leaderboard";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};
const inv = (no: string, exec: string, total: number, extra: any = {}) => ({
  invoiceNumber: no, date: "2026-11-05", type: "tax-invoice", status: "paid", salesExecutive: exec, total, paidAmount: total,
  items: [{ itemName: "A", quantity: 1 }], salesExecutiveIncentive: 10, ...extra,
});

test("one person however the name is typed; cancelled left out; return taken off", () => {
  const rows = leaderboardRows([
    inv("B1", "AMIT SINGH", 10000),
    inv("B2", "Amit Singh", 5000),
    inv("B3", "Amit Singh", 7000, { status: "cancelled" }),
    inv("C1", "Amit Singh", 2000, { type: "credit-note" }),
    inv("B4", "", 900),
  ]);
  const amit = rows.find((r) => r.staffName === "Amit Singh")!;
  assert.ok(amit, "shown in normal case");
  assert.equal(amit.totalInvoices, 2);
  assert.equal(amit.totalSales, 13000);
  assert.equal(amit.unitsSold, 1);
  assert.equal(amit.incentive, 20);
  assert.equal(amit.bills.length, 3);
  assert.deepEqual(amit.byDay, [{ date: "2026-11-05", amount: 13000 }]);
  assert.ok(rows.some((r) => r.staffName === NO_SALESMAN && r.totalSales === 900));
  assert.ok(!rows.some((r) => r.staffName === "Amit Kumar"));
});

console.log(`\n${passed} tests passed`);
