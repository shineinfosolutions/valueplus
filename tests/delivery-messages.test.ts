// Out for Delivery WhatsApp messages (lib/delivery-messages.ts).
import assert from "node:assert/strict";
import { customerDispatchMessage, driverDispatchMessage } from "@/lib/delivery-messages";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

const info = {
  invoiceNumber: "SVAK2026RI00168",
  customerName: "JAGDISH",
  customerPhone: "8009902316",
  address: "Medical College Road, Gorakhpur",
  items: [{ itemName: "VOLTAS AC 183INV", quantity: 1 }, { itemName: "Stabilizer", quantity: 2 }],
  driverName: "Ramesh",
  driverPhone: "9000000000",
  vehicleNo: "UP53 AB 1234",
  otp: "4821",
  trackUrl: "https://example.test/track/SVAK2026RI00168",
};

test("driver gets customer name, mobile, address and products with quantity, never the OTP or a map link", () => {
  const m = driverDispatchMessage(info);
  for (const s of ["JAGDISH", "8009902316", "Medical College Road, Gorakhpur", "• VOLTAS AC 183INV x1", "• Stabilizer x2"]) assert.ok(m.includes(s), s);
  assert.ok(!m.includes("4821"));
  assert.ok(!m.includes("google.com/maps"));
});

test("customer gets products, driver details, OTP and tracking link", () => {
  const m = customerDispatchMessage(info);
  for (const s of ["JAGDISH", "• VOLTAS AC 183INV x1", "Ramesh", "9000000000", "UP53 AB 1234", "4821", info.trackUrl]) assert.ok(m.includes(s), s);
});

console.log(`\n${passed} tests passed`);
