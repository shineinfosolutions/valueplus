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
  const text = String(raw || "");
  const imei = text.match(/(?<!\d)\d{15}(?!\d)/);
  if (imei) return imei[0];
  return text.toUpperCase().replace(/[^A-Z0-9]/g, "");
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
