// Scanned serial against the serial written on the bill (lib/delivery-serial.ts).
import assert from "node:assert/strict";
import { checkSerialOnBill } from "@/lib/delivery-serial";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("Havells QR link with letter O matches the bill's serial typed with a zero", () => {
  const items = [{ serialNumber: "A65PIZ5CYP0FZ5R" }];
  assert.equal(checkSerialOnBill("https://pta.havells.com/A65PIZ5CYPOFZ5R", items).matched, true);
  assert.equal(checkSerialOnBill("A65P1Z5CYPOFZ5R", items).matched, true);
});

test("a different serial still does not match", () => {
  const items = [{ serialNumber: "A65PIZ5CYP0FZ5R" }];
  assert.equal(checkSerialOnBill("https://pta.havells.com/B77QIZ5CYPOFZ9X", items).matched, false);
  assert.deepEqual(checkSerialOnBill("ABC123", []), { billHasSerials: false, matched: false });
});

console.log(`\n${passed} tests passed`);
