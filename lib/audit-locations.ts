/**
 * Where stock is counted in the Live Audit (owner's paper "Stock Status Report", 2026-11-17; Hotel taken out). Each
 * product is counted per place; its physical count is the sum. "Not billed" is stock sold but not billed yet: it has
 * left the store but the system still holds it, so it counts towards the system stock.
 */
export const AUDIT_LOCATIONS = [
  { key: "display", label: "Display" },
  { key: "godam", label: "Godam" },
  { key: "taramandal", label: "Taramandal" },
  { key: "gida", label: "GIDA" },
  { key: "notBilled", label: "Not Billed" },
] as const;

export type AuditLocationKey = (typeof AUDIT_LOCATIONS)[number]["key"];

/** The Mobile audit has its own places (owner, 2026-11-21): phones are on Display or in the Drawer. */
export const MOBILE_AUDIT_LOCATIONS = [
  { key: "display", label: "Display" },
  { key: "drawer", label: "Drawer" },
] as const;

/**
 * The places of an audit: Display / Drawer for a Mobile audit, the five places otherwise. A Mobile audit finished
 * before this (counted at Godam, GIDA, ...) keeps showing the five places, so nothing recorded is hidden.
 */
export function placesOfAudit(audit: { kind?: any; items?: any[] } | null | undefined): readonly { key: string; label: string }[] {
  if (audit?.kind !== "mobile") return AUDIT_LOCATIONS;
  const old = (audit.items || []).some((i: any) => ["godam", "taramandal", "gida", "notBilled"].some((k) => Number(i?.locations?.[k]) > 0));
  return old ? AUDIT_LOCATIONS : MOBILE_AUDIT_LOCATIONS;
}

/** A clean location count: only known places, whole numbers 0 or more (blank = 0). Null when nothing valid was sent. */
export function cleanLocations(raw: any): Record<AuditLocationKey, number> | null {
  if (!raw || typeof raw !== "object") return null;
  const out = {} as Record<AuditLocationKey, number>;
  for (const { key } of AUDIT_LOCATIONS) {
    const v = raw[key];
    if (v === undefined || v === null || v === "") {
      out[key] = 0;
      continue;
    }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) return null;
    out[key] = n;
  }
  return out;
}

export const locationTotal = (loc: Partial<Record<string, number>> | null | undefined) =>
  [...AUDIT_LOCATIONS, { key: "drawer" }].reduce((t, { key }) => t + (Number(loc?.[key]) || 0), 0);

/** The audit kinds: "mobile" (phones only), "electronic" (every product that is not a phone), "all" (older full audits). */
export type AuditKind = "mobile" | "electronic" | "all";
export const auditKindOf = (k: any): AuditKind => (k === "mobile" ? "mobile" : k === "electronic" ? "electronic" : "all");
