/**
 * Mobile and Electronic audits count by scanning only (owner, 2026-11-21): every piece's barcode / IMEI is scanned
 * once at the place it is (Display, Godam, Taramandal, GIDA); a product's count at a place is the number of its scans
 * there. "Not Billed" (sold, gone, not billed yet) cannot be scanned and stays a typed number.
 * No imports: used by the audit API, the screen and the tests.
 */

/** The places that are counted by scanning: Electronic audit every place except Not Billed; Mobile audit Display / Drawer. */
export const SCAN_PLACES = ["display", "godam", "taramandal", "gida"] as const;
export const MOBILE_SCAN_PLACES = ["display", "drawer"] as const;
export type ScanPlace = (typeof SCAN_PLACES)[number] | (typeof MOBILE_SCAN_PLACES)[number];
export const scanPlacesFor = (kind: any): readonly ScanPlace[] => (kind === "mobile" ? MOBILE_SCAN_PLACES : SCAN_PLACES);
export const isScanPlace = (p: any, kind?: any): p is ScanPlace => (scanPlacesFor(kind) as readonly string[]).includes(p);

export interface AuditScan {
  code: string;
  place: ScanPlace;
  at?: Date | string;
  by?: string;
}

/**
 * The code a scan stands for: a phone's 15-digit IMEI when the scan has one ("IMEI1: 8683... / IMEI2: ..." gives the
 * first), else the barcode's letters and digits in capitals.
 */
export function scanKey(raw: any): string {
  const text = String(raw || "").trim();
  const imei = text.match(/(?<!\d)\d{15}(?!\d)/);
  if (imei) return imei[0];
  return serialFromQr(text).toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * The serial number inside a QR code (owner, 2026-11-22): a link such as "https://pta.havells.com/A65PIZ5CYPOFZ5R"
 * (the serial is the last part, or a ?sn= / ?serial= value), or a text such as "SN: ABC123; MODEL: ..." Anything
 * else is returned as it is.
 */
export function serialFromQr(text: string): string {
  const t = String(text || "").trim();
  const kv = t.match(/(?:^|[\s;,|])(?:S\/?N|SR\.?\s*NO|SERIAL(?:\s*(?:NO|NUMBER))?)\s*[:=#]\s*([A-Za-z0-9-]{4,})/i);
  if (kv) return kv[1];
  if (/^(https?:\/\/|www\.)/i.test(t) || /^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S+/i.test(t)) {
    try {
      const u = new URL(/^https?:/i.test(t) ? t : `https://${t}`);
      for (const k of ["sn", "serial", "serialno", "serial_no", "s", "id"]) {
        const v = u.searchParams.get(k);
        if (v && v.length >= 4) return v;
      }
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length) return decodeURIComponent(parts[parts.length - 1]);
    } catch {
      /* not a link */
    }
  }
  return t;
}

/** Letter O and zero, letter I and one, look alike on stickers: a code matches either way. */
export const alikeKey = (code: string) => String(code || "").toUpperCase().replace(/O/g, "0").replace(/I/g, "1");

/** A case-insensitive whole-code pattern where O / 0 and I / 1 stand for each other (for the database look-up). */
export function alikePattern(code: string): RegExp {
  const body = String(code || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .split("")
    .map((c) => (c === "O" || c === "0" ? "[O0]" : c === "I" || c === "1" ? "[I1]" : c))
    .join("");
  return new RegExp(`^${body}$`, "i");
}

/** The place-wise count from the scans: Mobile audit Display / Drawer; otherwise the four places with the typed Not Billed. */
export function scanLocations(scans: AuditScan[] | null | undefined, notBilled = 0, kind?: any): Record<string, number> {
  const out: Record<string, number> =
    kind === "mobile" ? { display: 0, drawer: 0 } : { display: 0, godam: 0, taramandal: 0, gida: 0, notBilled: Math.max(0, Math.floor(Number(notBilled) || 0)) };
  for (const s of scans || []) if (isScanPlace(s.place, kind)) out[s.place] += 1;
  return out;
}

/** Audits counted by scanning: the Mobile and the Electronic audit. */
export const isScanAudit = (kind: any) => kind === "mobile" || kind === "electronic";
