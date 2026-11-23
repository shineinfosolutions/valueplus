// The WhatsApp photo link: signed code, expiry, which photos it shows (lib/photo-link.ts).
import assert from "node:assert/strict";
import { makePhotoCode, photoKeysOf, readPhotoCode } from "@/lib/photo-link";

let passed = 0;
const test = async (name: string, fn: () => Promise<void> | void) => {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
};

(async () => {
  await test("a code opens its own bill; a changed code or another secret does not", async () => {
    const code = await makePhotoCode("SVAK2026RI00171", "secret-1");
    assert.equal(await readPhotoCode(code, "secret-1"), "SVAK2026RI00171");
    assert.equal(await readPhotoCode(code, "secret-2"), null);
    const [body, mac] = code.split(".");
    const other = (await makePhotoCode("SVAK2026RI00172", "secret-1")).split(".")[0];
    assert.equal(await readPhotoCode(`${other}.${mac}`, "secret-1"), null);
    // A changed signature (its first character swapped for a different one) is refused.
    assert.equal(await readPhotoCode(`${body}.${mac[0] === "A" ? "B" : "A"}${mac.slice(1)}`, "secret-1"), null);
    assert.equal(await readPhotoCode("rubbish", "secret-1"), null);
  });

  await test("the code stops working after 30 days", async () => {
    const t0 = Date.UTC(2026, 10, 20);
    const code = await makePhotoCode("SVAK2026RI00171", "s", t0);
    assert.equal(await readPhotoCode(code, "s", t0 + 29 * 86400e3), "SVAK2026RI00171");
    assert.equal(await readPhotoCode(code, "s", t0 + 31 * 86400e3), null);
  });

  await test("photos shown: store front/back/side per product (scan left out), delivery boy's photos without scans", () => {
    const keys = photoKeysOf({
      storeExit: { lines: [
        { lineIndex: 1, photoKeys: ["b-scan", "b-front", "b-back", "b-side"] },
        { lineIndex: 0, photoKeys: ["a-scan", "a-front", "a-back", "a-side"] },
      ] },
      deliveryProofKeys: ["delivery-proofs/X-1-scan-1.jpg", "delivery-proofs/X-1-2.jpg", "delivery-proofs/X-1-3.jpg"],
    });
    assert.deepEqual(keys, ["a-front", "a-back", "a-side", "b-front", "b-back", "b-side", "delivery-proofs/X-1-2.jpg", "delivery-proofs/X-1-3.jpg"]);
    assert.deepEqual(photoKeysOf({}), []);
  });

  console.log(`\n${passed} tests passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
