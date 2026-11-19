// Split ACs: indoor + outdoor units (lib/ac-pair.ts).
import assert from "node:assert/strict";
import { acPairKey, buildAcSets, isOutdoorUnit } from "@/lib/ac-pair";

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test("outdoor unit: OU / OUTDOOR in the name and priced ₹10 or less", () => {
  assert.equal(isOutdoorUnit({ name: "VOLTAS SAC 183INV VERTIS ZENITH GOLD-1 OU- VOLTAS", sellingPrice: 1 }), true);
  assert.equal(isOutdoorUnit({ name: "ASUQ18LNXE.ANLG OU-LG", sellingPrice: 1 }), true);
  assert.equal(isOutdoorUnit({ name: "GLS18I3AGCHC OU- LLOYD", sellingPrice: 1 }), true);
  assert.equal(isOutdoorUnit({ name: "VOLTAS SAC 183INV VERTIS ZENITH GOLD-1-4504231- VOLTAS", sellingPrice: 32203 }), false);
  assert.equal(isOutdoorUnit({ name: "HOUSE FAN", sellingPrice: 1 }), false);
  assert.equal(isOutdoorUnit({ name: "X OU", sellingPrice: 5000 }), false);
});

test("indoor and outdoor give the same model key", () => {
  assert.equal(acPairKey("VOLTAS SAC 183INV VERTIS ZENITH GOLD-1 OU- VOLTAS"), acPairKey("VOLTAS SAC 183INV VERTIS ZENITH GOLD-1-4504231- VOLTAS"));
  assert.equal(acPairKey("GLS18I3AGCHC OU- LLOYD"), acPairKey("GLS18I3AGCHC- LLOYD"));
  assert.equal(acPairKey("VP0012024 - GLS19I3AGAHF OU- LLOYD"), acPairKey("GLS19I3AGAHF- LLOYD"));
});

test("the set: VSP from the indoor unit, split indoor + outdoor; an outdoor unit with no indoor in the list", () => {
  const sets = buildAcSets([
    { _id: "o1", name: "VOLTAS SAC 183INV VERTIS ZENITH GOLD-1 OU- VOLTAS", sellingPrice: 1, vsp: 29990 },
    { _id: "i1", name: "VOLTAS SAC 183INV VERTIS ZENITH GOLD-1-4504231- VOLTAS", sellingPrice: 32203, vsp: 29990 },
    { _id: "o2", name: "ASUQ18LNXE.ANLG OU-LG", sellingPrice: 1, vsp: 39690 },
    { _id: "x", name: "HAIER FRIDGE", sellingPrice: 20000, vsp: 21000 },
  ]);
  assert.deepEqual(sets.get("o1"), { role: "outdoor", setVsp: 29990, indoorPrice: 29989, outdoorPrice: 1, partnerName: "VOLTAS SAC 183INV VERTIS ZENITH GOLD-1-4504231- VOLTAS" });
  assert.equal(sets.get("i1")!.role, "indoor");
  assert.equal(sets.get("i1")!.partnerName, "VOLTAS SAC 183INV VERTIS ZENITH GOLD-1 OU- VOLTAS");
  assert.deepEqual(sets.get("o2"), { role: "outdoor", setVsp: 39690, indoorPrice: 39689, outdoorPrice: 1, partnerName: "" });
  assert.equal(sets.has("x"), false);
});

console.log(`\n${passed} tests passed`);
