/**
 * The delivery address can be changed when the goods leave (owner, 2026-11-21): at Send for delivery, and at Immediate
 * Handover when our driver takes it (paid by us). Only the bill's delivery (shipping) address changes; the customer's
 * own billing address stays. No imports: used on the server and the screens.
 */

/** The address the goods go to: the bill's delivery address, else the customer's address and city. */
export function deliveryAddressOf(inv: { shippingAddress?: any; customerAddress?: any; customerCity?: any } | null | undefined): string {
  const ship = String(inv?.shippingAddress || "").trim();
  if (ship) return ship;
  const addr = String(inv?.customerAddress || "").trim();
  const city = String(inv?.customerCity || "").trim();
  return addr && city && !addr.toLowerCase().includes(city.toLowerCase()) ? `${addr}, ${city}` : addr || city;
}

export interface NewAddressInput {
  street?: any;
  city?: any;
  pin?: any;
}

/** Checks a changed address and gives the bill fields to save, and the one-line text. */
export function deliveryAddressRecord(
  input: NewAddressInput | null | undefined
): { ok: true; text: string; record: Record<string, any> } | { ok: false; error: string } {
  const street = String(input?.street || "").trim().replace(/\s+/g, " ");
  const city = String(input?.city || "").trim().replace(/\s+/g, " ");
  const pin = String(input?.pin || "").replace(/\D/g, "");
  if (street.length < 5) return { ok: false, error: "Write the new delivery address (house, street, area)." };
  if (pin && pin.length !== 6) return { ok: false, error: "The PIN code must have 6 digits." };
  const text = [street, city].filter(Boolean).join(", ") + (pin ? ` - ${pin}` : "");
  return {
    ok: true,
    text,
    record: { shippingAddress: text, shippingStreet: street, shippingCity: city, shippingPin: pin, isShippingSameAsBilling: false },
  };
}
