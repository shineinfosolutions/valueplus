// Changing the delivery address when the goods leave (lib/delivery-address.ts).
import assert from "node:assert/strict";
import { deliveryAddressOf, deliveryAddressRecord } from "@/lib/delivery-address";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("the address the goods go to: delivery address, else customer's address and city", () => {
  assert.equal(deliveryAddressOf({ shippingAddress: "Medical College Road", customerAddress: "Kurnghat" }), "Medical College Road");
  assert.equal(deliveryAddressOf({ customerAddress: "Adarsh Nagar Kurnghat", customerCity: "Gorakhpur" }), "Adarsh Nagar Kurnghat, Gorakhpur");
  assert.equal(deliveryAddressOf({ customerAddress: "Kurnghat, Gorakhpur", customerCity: "Gorakhpur" }), "Kurnghat, Gorakhpur");
  assert.equal(deliveryAddressOf({}), "");
});

test("a new address: saved as the delivery address only; too short or a bad PIN is refused", () => {
  const r = deliveryAddressRecord({ street: " Shop 4,  Golghar ", city: "Gorakhpur", pin: "273001" });
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.text, "Shop 4, Golghar, Gorakhpur - 273001");
    assert.deepEqual(r.record, { shippingAddress: r.text, shippingStreet: "Shop 4, Golghar", shippingCity: "Gorakhpur", shippingPin: "273001", isShippingSameAsBilling: false });
    assert.equal("customerAddress" in r.record, false);
  }
  assert.equal(deliveryAddressRecord({ street: "abc" }).ok, false);
  assert.equal(deliveryAddressRecord({ street: "Golghar main road", pin: "2730" }).ok, false);
});

console.log(`\n${passed} tests passed`);
