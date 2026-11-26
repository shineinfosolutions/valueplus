// The salesman's price from the brand sheet (lib/sales-price.ts) and the sheet's MOP / V+NLC (lib/vsp-import.ts).
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { salesPriceOf } from "@/lib/sales-price";
import { matchVspRows, parseVspWorkbook, phoneKey, priceUpdateSet, vnlcColumn } from "@/lib/vsp-import";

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

test("phones match on brand, RAM, storage and model words, not the colour", () => {
  assert.deepEqual(phoneKey("Y31 5G(6+256G)"), { ram: 6, rom: 256, model: "Y31" });
  assert.deepEqual(phoneKey("VIVO Y31 5G DIAMOND GREEN 6/256GB- VIVO"), { ram: 6, rom: 256, model: "Y31" });
  assert.deepEqual(phoneKey("OPPO F33 PRO 5G CPH2835 INDIA 256GB 8GB STARRY"), phoneKey("F33 Pro 5G CPH2835 8+256GB"));
  assert.notDeepEqual(phoneKey("realme 16 Pro+ 5G (8GB+128GB)"), phoneKey("realme 16 Pro 5G (8GB+128GB)"));
  assert.equal(phoneKey("Haier HWM70-306 washing machine"), null);
  const { rows } = parseVspWorkbook(
    book({
      VIVO: [
        ["MODEL", "MOP", "V+NLC", "VSP"],
        ["S2(8+256G)", 47999, 44953, 49999],
        ["Y31 5G(6+256G)", 31999, 29357, 31999],
      ],
    })
  );
  const items = [
    { _id: "s2", name: "VIVO S2 SAPPHIRE BLUE 8G+256G- VIVO", brand: "VIVO" },
    { _id: "y31", name: "VIVO Y31 5G DIAMOND GREEN 6/256GB- VIVO", brand: "VIVO" },
    { _id: "y31p", name: "VIVO Y31 PRO 5G BLUE 6/256GB- VIVO", brand: "VIVO" },
  ];
  const r = matchVspRows(rows, items);
  assert.deepEqual(r.updates.map((u) => [u.itemId, u.newVnlc]).sort(), [["s2", 44953], ["y31", 29357]]);
});

test("'Model Name', 'Product Description' and 'SKU Code' columns are read", () => {
  const { rows } = parseVspWorkbook(
    book({
      Fans: [["VP CODE", "SKU Code", "Model Name", "MRP", "New V+ NLC", "New VSP"], ["-", 281481, "Turbo Neo 1200mm White CF", 5830, 2410, 2999]],
      Carrier: [["VP Code", "Product Description", "New V+NLC", "new VSP"], ["-", "12K XCEL EDGE GXi INVERTER R32 SPLIT AC_CAI12CE3R36F0", 29500, 38290]],
      JBL: [["Item No.", "SKU Code", "HSN CODE", "New V+NLC", "New VSP"], ["VP0002680", "JBLSB590BLKIN", "8518 2910", 21770, 25990]],
    })
  );
  assert.deepEqual(rows.map((r) => [r.sheet, r.cost]), [["Fans", 2410], ["Carrier", 29500], ["JBL", 21770]]);
});

test("a price update writes VSP, V+NLC and MOP, never the purchase price", () => {
  const set = priceUpdateSet({ newVsp: 19999, newVnlc: 17430, newMop: null }, "Admin", "VIVO.xlsx");
  assert.equal(set.vsp, 19999);
  assert.equal(set.vNlc, 17430);
  assert.equal(set.vspUpdatedFrom, "VIVO.xlsx");
  assert.ok(!("mop" in set) && !("purchasePrice" in set));
});

console.log(`\n${passed} tests passed`);
