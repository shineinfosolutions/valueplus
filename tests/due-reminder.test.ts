// WhatsApp payment reminder from the dues list (lib/due-reminder.ts).
import assert from "node:assert/strict";
import { dueReminderMessage, remindedLabel } from "@/lib/due-reminder";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

const inv = { customerName: "ABHISHEK HOSPITALITY", invoiceNumber: "SVAK2026RI00165", date: "2026-11-18", dueDate: "2026-11-18", balanceAmount: 37000 };

test("late: amount, bill, promised date and days late", () => {
  const m = dueReminderMessage(inv, "2026-11-21");
  for (const s of ["Dear ABHISHEK HOSPITALITY,", "₹37,000 is still pending on your bill SVAK2026RI00165 (18 Nov 2026).", "Promised date: 18 Nov 2026 (3 days late).", "Please pay urgently"]) assert.ok(m.includes(s), s);
});

test("due today / still to come / no date", () => {
  assert.ok(dueReminderMessage(inv, "2026-11-18").includes("Promised date: today, 18 Nov 2026."));
  assert.ok(dueReminderMessage({ ...inv, dueDate: "2026-11-25" }, "2026-11-21").includes("Please pay by 25 Nov 2026."));
  assert.ok(!dueReminderMessage({ ...inv, dueDate: "" }, "2026-11-21").includes("Promised"));
});

test("reminded label", () => {
  const day = (v: any) => String(v).slice(0, 10);
  assert.equal(remindedLabel("2026-11-21T05:00:00Z", "2026-11-21", day), "Reminded today");
  assert.equal(remindedLabel("2026-11-20", "2026-11-21", day), "Reminded yesterday");
  assert.equal(remindedLabel("2026-11-18", "2026-11-21", day), "Reminded 3 days ago");
  assert.equal(remindedLabel(null, "2026-11-21", day), "");
});

console.log(`\n${passed} tests passed`);
