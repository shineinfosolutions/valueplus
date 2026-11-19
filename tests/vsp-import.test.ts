// Price-sheet reading (lib/vsp-import.ts): V-Guard's column names.
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { matchVspRows, parseVspWorkbook } from "@/lib/vsp-import";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

const book = (sheets: Record<string, any[][]>) => {
  const wb = XLSX.utils.book_new();
  for (const [n, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
};

test("V-Guard: 'MODAL' and 'SKU Name' are model columns, 'Item No.' holds the VP code", () => {
  const r = parseVspWorkbook(
    book({
      Stabilizer: [
        ["Item No.", "CAT", "FROM ", "TO ", "MODAL", "MRP", "NEW V+NLC", "New VSP"],
        ["VP0005176", "Stabilizer AC", 170, 270, "VG 400", 2900, 1670, 2500],
        ["-", "Stabilizer AC", 160, 270, "Arizor SD 4170", 3200, 2020, 2600],
      ],
      Battery: [
        ["CAT", "SKU Name", "Specification", "MRP", "New V+NLC", "New VSP", "Status"],
        ["Battery", "VT 12V - 165", "152 AH", 20090, 13150, 16890, "Plano"],
        ["Battery", "VT 170 Dlx", "155 AH", 21190, 15020, 19090, ""],
      ],
    })
  );
  assert.equal(r.rows.length, 4);
  const vg = r.rows.find((x) => x.model === "VG 400")!;
  assert.ok(vg.codes.includes("VP0005176"));
  assert.equal(vg.vsp, 2500);
  assert.ok(r.rows.some((x) => x.model === "VT 12V - 165" && x.vsp === 16890));
});

test("V-Guard models written with spaces match the right products, never on the first word alone", () => {
  const r = parseVspWorkbook(
    book({
      Battery: [
        ["CAT", "SKU Name", "Specification", "MRP", "New V+NLC", "New VSP", "Status"],
        ["Battery", "VT 12V - 165", "152 AH", 20090, 13150, 16890, ""],
        ["Stabilizer", "Prime M 1150", "", 9000, 6000, 7990, ""],
        ["Stabilizer", "Prime 2250 MiLi", "", 16000, 11000, 14390, ""],
        ["Stabilizer", "PRIME 1250 MiLi", "", 9500, 7000, 8990, ""],
      ],
    })
  );
  const items = [
    { _id: "1", name: "VT 12V - 165- V-GUARD", vsp: 12816 },
    { _id: "2", name: "PRIME M 1150- V-GUARD", vsp: 5760 },
    { _id: "3", name: "PRIME 2250 MILI V-GUARD", vsp: 11178 },
  ];
  const m = matchVspRows(r.rows, items);
  const byName = Object.fromEntries(m.updates.map((u) => [u.name, u.newVsp]));
  assert.deepEqual(byName, { "VT 12V - 165- V-GUARD": 16890, "PRIME M 1150- V-GUARD": 7990, "PRIME 2250 MILI V-GUARD": 14390 });
  assert.ok(m.notAdded.some((n) => n.model === "PRIME 1250 MiLi"), "PRIME 1250 is not in the list: not matched to another PRIME");
});

test("AC outdoor unit (₹1): the sheet's VSP goes on the indoor unit only", () => {
  const r = parseVspWorkbook(book({ AC: [["Model", "New VSP"], ["GLS18I3AGCHC", 38990]] }));
  const items = [
    { _id: "in", name: "GLS18I3AGCHC- LLOYD", sellingPrice: 41000, vsp: 0 },
    { _id: "out", name: "GLS18I3AGCHC OU- LLOYD", sellingPrice: 1, vsp: 0 },
  ];
  const m = matchVspRows(r.rows, items);
  assert.deepEqual(m.updates.map((u) => u.itemId), ["in"]);
  assert.equal(m.skipped.length, 1);
  assert.match(m.skipped[0].message, /outdoor unit/);
});

console.log(`\n${passed} tests passed`);
