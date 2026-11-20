/**
 * A link to a bill's delivery photos that opens without signing in (owner, 2026-11-20: the WhatsApp group gets one
 * short message with a link to every photo). The code carries the bill number and an expiry date, signed with the
 * server secret (HMAC-SHA256), so nothing is stored and nobody can make a link for another bill. Valid 30 days.
 */

export const PHOTO_LINK_DAYS = 30;

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function sign(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
  return b64url(mac.slice(0, 18));
}

/** The code for a bill's photos, valid until `now` + 30 days. */
export async function makePhotoCode(invoiceNumber: string, secret: string, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + PHOTO_LINK_DAYS * 86400;
  const body = b64url(enc.encode(`${invoiceNumber}|${exp}`));
  return `${body}.${await sign(secret, body)}`;
}

/** The bill number of a valid, unexpired code; null otherwise. */
export async function readPhotoCode(code: string, secret: string, now = Date.now()): Promise<string | null> {
  try {
    const [body, mac] = String(code || "").split(".");
    if (!body || !mac) return null;
    if ((await sign(secret, body)) !== mac) return null;
    const [invoiceNumber, exp] = new TextDecoder().decode(fromB64url(body)).split("|");
    if (!invoiceNumber || !(Number(exp) * 1000 > now)) return null;
    return invoiceNumber;
  } catch {
    return null;
  }
}

export const photoLinkSecret = () => process.env.NEXTAUTH_SECRET || "fallback_secret_value_for_development";

/**
 * The photos to show for a bill, in order: the store photos of each product (front, back, side; the serial barcode
 * scan, the first photo of each product, is left out) and the delivery boy's photos (their barcode scans are left out).
 */
export function photoKeysOf(invoice: any): string[] {
  const store = [...(invoice?.storeExit?.lines || [])]
    .sort((a: any, b: any) => (Number(a.lineIndex) || 0) - (Number(b.lineIndex) || 0))
    .flatMap((l: any) => (Array.isArray(l.photoKeys) ? l.photoKeys.slice(1) : []));
  const proof: string[] = invoice?.deliveryProofKeys?.length ? invoice.deliveryProofKeys : invoice?.deliveryProofKey ? [invoice.deliveryProofKey] : [];
  return [...store, ...proof.filter((k) => !/-scan-\d+\./.test(k))].filter(Boolean);
}
