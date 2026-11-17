// Cashier evening rules (lib/cashier-checkout.ts): tonight's cash audit window and the reminder slots.
import assert from "node:assert/strict";
import { isReminderSlot, istMinutes, tonightWindowDate } from "@/lib/cashier-checkout";
import { hasCashierDuties } from "@/lib/cashier-duty";
import { summarySectionsForRole } from "@/lib/me-summary";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};
// India time hh:mm on 17 Nov 2026 as a real instant (IST = UTC + 5:30).
const ist = (hh: number, mm: number) => new Date(Date.UTC(2026, 10, 17, hh, mm) - 5.5 * 3600 * 1000);

test("minutes are India time", () => {
  assert.equal(istMinutes(ist(20, 50)), 20 * 60 + 50);
});

test("tonight's cash audit opens at 8:30 PM", () => {
  assert.equal(tonightWindowDate(ist(20, 29)), null);
  assert.ok(tonightWindowDate(ist(20, 30)));
  assert.ok(tonightWindowDate(ist(23, 55)));
});

test("reminders at 8:50 PM and every 30 minutes after", () => {
  for (const [h, m] of [[20, 50], [21, 20], [21, 50], [22, 20], [23, 50]]) assert.equal(isReminderSlot(ist(h, m)), true, `${h}:${m}`);
  for (const [h, m] of [[20, 45], [20, 55], [21, 0], [21, 15], [21, 25], [19, 50]]) assert.equal(isReminderSlot(ist(h, m)), false, `${h}:${m}`);
});

test("cashier duties: the role, or Cashier in the designation (a Manager keeps the Manager's access)", () => {
  assert.equal(hasCashierDuties("cashier", ""), true);
  assert.equal(hasCashierDuties("manager", "Biller / Cashier"), true);
  assert.equal(hasCashierDuties("manager", "Store Manager"), false);
  assert.equal(hasCashierDuties("salesman", undefined), false);
  const plain = summarySectionsForRole("manager");
  const withDuties = summarySectionsForRole("manager", true);
  assert.equal(plain.includes("dayClose"), false);
  assert.equal(withDuties.includes("dayClose"), true);
  for (const s of plain) assert.ok(withDuties.includes(s), s);
});

console.log(`\n${passed} tests passed`);
