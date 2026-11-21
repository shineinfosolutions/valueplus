// Who pays the delivery, asked again at handover / send for delivery (lib/delivery-charge.ts).
import assert from "node:assert/strict";
import { billedDelivery, deliveryChargeRecord } from "@/lib/delivery-charge";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("the bill's own delivery charge: customer with amount, us with none, old bills by the amount", () => {
  assert.deepEqual(billedDelivery({ freightPaidBy: "customer", freightCharges: 300 }), { paidBy: "customer", charge: 300 });
  assert.deepEqual(billedDelivery({ freightPaidBy: "us", freightCharges: 0 }), { paidBy: "us", charge: 0 });
  assert.deepEqual(billedDelivery({ shippingCharges: 250 }), { paidBy: "customer", charge: 250 });
  assert.deepEqual(billedDelivery({}), { paidBy: "us", charge: 0 });
});

test("paid by customer saves only the choice; paid by us needs the driver and our charge", () => {
  assert.deepEqual(deliveryChargeRecord({ deliveryPaidBy: "customer" }, "Ansh"), { ok: true, record: { deliveryPaidBy: "customer" } });
  assert.equal(deliveryChargeRecord({}, "Ansh").ok, false);
  assert.equal(deliveryChargeRecord({ deliveryPaidBy: "us", deliveryCost: 200 }, "Ansh").ok, false);
  assert.equal(deliveryChargeRecord({ deliveryPaidBy: "us", driverName: "Ramu", deliveryCost: 0 }, "Ansh").ok, false);
  assert.deepEqual(deliveryChargeRecord({ deliveryPaidBy: "us", driverName: "Ramu", deliveryCost: "200" }, "Ansh"), {
    ok: true,
    record: { deliveryPaidBy: "us", deliveryCostByUs: 200, deliveryCostBy: "Ansh" },
  });
});

test("a second handover trip adds to what was already recorded", () => {
  const r = deliveryChargeRecord({ deliveryPaidBy: "us", driverName: "Ramu", deliveryCost: 150 }, "Ansh", 200);
  assert.equal(r.ok && r.record.deliveryCostByUs, 350);
});

console.log(`\n${passed} tests passed`);
