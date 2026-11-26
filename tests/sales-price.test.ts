// The salesman's price from the brand sheet (lib/sales-price.ts) and the sheet's MOP / V+NLC (lib/vsp-import.ts).
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { salesPriceOf } from "@/lib/sales-price";
import { matchVspRows, parseVspWorkbook, vnlcColumn } from "@/lib/vsp-import";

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

test("salesman price: V+NLC + 25%, rounded, never above the MRP; the VSP without a V+NLC", () => {
  assert.equal(salesPriceOf({ vNlc: 17430, vsp: 19999 }), 21788);
  assert.equal(salesPriceOf({ vNlc: 17430, vsp: 19999, mrp: 20999 }), 20999);
  assert.equal(salesPriceOf({ vNlc: 0, vsp: 19999, sellingPrice: 21000 }), 19999);
  assert.equal(salesPriceOf({ sellingPrice: 21000 }), 21000);
  assert.equal(salesPriceOf(null), 0);
});

test("the new V+NLC column is taken, not the current or special one", () => {
  assert.equal(vnlcColumn(["Model", "MRP", "Current V+NLC", "NEW V+NLC FROM 1ST DEC", "VSP"]), 3);
  assert.equal(vnlcColumn(["Model", "MRP", "New V+NLC", "Diwali Special V+NLC", "New VSP"]), 2);
  assert.equal(vnlcColumn(["Model", "Revised V+NLC", "Revised Diwali Special V+NLC"]), 1);
  assert.equal(vnlcColumn(["Model", "Special V+NLC till 30th Nov. 26", "New VSP"]), 1);
  assert.equal(vnlcColumn(["Model", "VSP"]), -1);
});

test("the sheet's MOP and V+NLC are saved on the product (never the purchase price)", () => {
  const { rows } = parseVspWorkbook(
    book({
      VIVO: [
        ["MODEL", "MOP", "MARGIN %", "V+NLC", "VSP"],
        ["Y11 5G(4+64G)", 18999, 0.09, 17430, 19999],
      ],
    })
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mop, 18999);
  assert.equal(rows[0].cost, 17430);
  const item = { _id: "a", name: "Y11 5G(4+64G) VIVO", purchasePrice: 17000, vsp: 19999, vNlc: 0, mop: 0 };
  const r = matchVspRows(rows, [item]);
  assert.equal(r.updates.length, 1);
  const u = r.updates[0];
  assert.equal(u.newCost, null);
  assert.equal(u.newVsp, null);
  assert.equal(u.newVnlc, 17430);
  assert.equal(u.newMop, 18999);
  // The same prices again: nothing to change.
  const again = matchVspRows(rows, [{ ...item, vNlc: 17430, mop: 18999 }]);
  assert.equal(again.updates.length, 0);
});

console.log(`\n${passed} tests passed`);
