// Scan-only audit counting (lib/audit-scan.ts).
import assert from "node:assert/strict";
import { isScanAudit, scanKey, scanLocations } from "@/lib/audit-scan";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("scan key: a phone's IMEI, else the barcode in capitals", () => {
  assert.equal(scanKey("IMEI1: 868372071234567 IMEI2: 868372071234575"), "868372071234567");
  assert.equal(scanKey(" a65piz5cyp0fz5r "), "A65PIZ5CYP0FZ5R");
  assert.equal(scanKey("SN-605PL TV314681"), "SN605PLTV314681");
});

test("count per place from the scans; Not Billed typed", () => {
  const loc = scanLocations(
    [
      { code: "A", place: "display" },
      { code: "B", place: "display" },
      { code: "C", place: "godam" },
      { code: "D", place: "notBilled" as any },
    ],
    2
  );
  assert.deepEqual(loc, { display: 2, godam: 1, taramandal: 0, gida: 0, notBilled: 2 });
  assert.equal(isScanAudit("mobile"), true);
  assert.equal(isScanAudit("electronic"), true);
  assert.equal(isScanAudit("all"), false);
});

test("Mobile audit: only Display and Drawer", () => {
  const loc = scanLocations([{ code: "A", place: "display" }, { code: "B", place: "drawer" }, { code: "C", place: "godam" }], 5, "mobile");
  assert.deepEqual(loc, { display: 1, drawer: 1 });
});

console.log(`\n${passed} tests passed`);
