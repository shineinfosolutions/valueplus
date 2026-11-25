// Products in stock with fewer saved serial numbers than pieces, and cleaning the ones typed in (lib/missing-serials.ts).
import assert from "node:assert/strict";
import { cleanNewSerials, missingRows } from "@/lib/missing-serials";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("only products with stock and too few saved serial numbers are listed, most missing first", () => {
  const rows = missingRows(
    [
      { _id: "a", name: "Realme 16T Red", currentStock: 1, mobile: true },
      { _id: "b", name: "Haier HWM70", currentStock: 5 },
      { _id: "c", name: "Fan", currentStock: 2 },
      { _id: "d", name: "Sold out", currentStock: 0 },
    ],
    new Map([["b", 2], ["c", 2]])
  );
  assert.deepEqual(rows.map((r) => [r.itemId, r.stock, r.saved, r.missing]), [["b", 5, 2, 3], ["a", 1, 0, 1]]);
  assert.equal(rows[1].mobile, true);
});

test("a phone takes only valid IMEIs; serials are upper case and never twice", () => {
  assert.deepEqual(cleanNewSerials(["IMEI1: 868085085041913", "868085085041914", "868085085041913"], true), {
    good: ["868085085041913"],
    refused: ["868085085041914: not a valid IMEI (15 digits)"],
  });
  assert.deepEqual(cleanNewSerials(["cb0muv01 k01pls", "AB12", " ", "CB0MUV01K01PLS"], false), {
    good: ["CB0MUV01K01PLS"],
    refused: ["AB12: too short for a serial number"],
  });
});

console.log(`\n${passed} tests passed`);
