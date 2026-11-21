// One-calendar From - To range (lib/range-pick.ts).
import assert from "node:assert/strict";
import { monthGrid, rangeLabel, tapDay } from "@/lib/range-pick";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("first tap From, second tap To; same day twice = one day; earlier To swaps; a new tap starts again", () => {
  let s = { from: "2026-11-21", to: "2026-11-21", picking: false };
  s = tapDay(s, "2026-11-01");
  assert.deepEqual(s, { from: "2026-11-01", to: "2026-11-01", picking: true });
  s = tapDay(s, "2026-11-15");
  assert.deepEqual(s, { from: "2026-11-01", to: "2026-11-15", picking: false });
  assert.deepEqual(tapDay(tapDay(s, "2026-11-20"), "2026-11-20"), { from: "2026-11-20", to: "2026-11-20", picking: false });
  assert.deepEqual(tapDay(tapDay(s, "2026-11-20"), "2026-11-05"), { from: "2026-11-05", to: "2026-11-20", picking: false });
});

test("month grid starts on Monday; labels", () => {
  const nov = monthGrid(2026, 11); // 1 Nov 2026 is a Sunday
  assert.equal(nov.filter((d) => d === null).length, 6);
  assert.equal(nov[6], "2026-11-01");
  assert.equal(nov[nov.length - 1], "2026-11-30");
  assert.equal(rangeLabel("2026-11-01", "2026-11-15"), "1 Nov – 15 Nov");
  assert.equal(rangeLabel("2026-11-20", "2026-11-20"), "20 Nov");
  assert.equal(rangeLabel("2025-12-25", "2026-01-05"), "25 Dec 2025 – 5 Jan 2026");
});

console.log(`\n${passed} tests passed`);
