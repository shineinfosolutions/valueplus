// Live Audit location-wise counts (lib/audit-locations.ts).
import assert from "node:assert/strict";
import { AUDIT_LOCATIONS, auditKindOf, cleanLocations, locationTotal } from "@/lib/audit-locations";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("the places on the sheet, without Hotel", () => {
  assert.deepEqual(AUDIT_LOCATIONS.map((l) => l.label), ["Display", "Godam", "Taramandal", "GIDA", "Not Billed"]);
});

test("blank boxes are 0 and the total is the sum (Not Billed included)", () => {
  const loc = cleanLocations({ display: 1, godam: "2", notBilled: 1 });
  assert.deepEqual(loc, { display: 1, godam: 2, taramandal: 0, gida: 0, notBilled: 1 });
  assert.equal(locationTotal(loc), 4);
});

test("bad numbers are refused, unknown places ignored", () => {
  assert.equal(cleanLocations({ display: -1 }), null);
  assert.equal(cleanLocations({ godam: 1.5 }), null);
  assert.equal(cleanLocations({ display: "abc" }), null);
  assert.equal(cleanLocations(null), null);
  assert.deepEqual(cleanLocations({ hotel: 5, display: 1 }), { display: 1, godam: 0, taramandal: 0, gida: 0, notBilled: 0 });
});

test("audit kinds", () => {
  assert.equal(auditKindOf("mobile"), "mobile");
  assert.equal(auditKindOf("electronic"), "electronic");
  assert.equal(auditKindOf("all"), "all");
  assert.equal(auditKindOf(undefined), "all");
});

console.log(`\n${passed} tests passed`);
