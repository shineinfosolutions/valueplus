/**
 * Who pays the delivery, asked again when the goods leave the store (owner, 2026-11-21): at Immediate Handover and at
 * Send for delivery. "customer": the delivery charge already on the bill (shown, never changed here). "us": the driver
 * and what we pay them (never added to the bill). The bill's own freightPaidBy / freightCharges stay as billed.
 * No imports: used on the server and the screens.
 */

export type DeliveryPaidBy = "us" | "customer";

/** The bill's delivery charge and who it was billed to (old bills: a charge means the customer paid). */
export function billedDelivery(inv: { freightPaidBy?: any; freightCharges?: any; shippingCharges?: any }): { paidBy: DeliveryPaidBy; charge: number } {
  const charge = Number(inv?.freightCharges) || Number(inv?.shippingCharges) || 0;
  const paidBy: DeliveryPaidBy = inv?.freightPaidBy === "customer" || (inv?.freightPaidBy !== "us" && charge > 0) ? "customer" : "us";
  return { paidBy, charge: paidBy === "customer" ? charge : 0 };
}

export interface DeliveryChargeInput {
  deliveryPaidBy?: any;
  deliveryCost?: any;
  driverName?: any;
  driverPhone?: any;
}

/**
 * Checks the answer and gives the fields to save on the bill. `previousCost` is what a handover in parts already
 * recorded (a second trip adds to it).
 */
export function deliveryChargeRecord(
  input: DeliveryChargeInput,
  actorName: string,
  previousCost = 0
): { ok: true; record: Record<string, any> } | { ok: false; error: string } {
  const paidBy = input?.deliveryPaidBy === "us" ? "us" : input?.deliveryPaidBy === "customer" ? "customer" : "";
  if (!paidBy) return { ok: false, error: "Choose who pays the delivery: Paid by customer or Paid by us." };
  if (paidBy === "customer") return { ok: true, record: { deliveryPaidBy: "customer" } };
  const driverName = String(input?.driverName || "").trim();
  const cost = Math.round((Number(input?.deliveryCost) || 0) * 100) / 100;
  if (!driverName) return { ok: false, error: "Paid by us: choose the driver." };
  if (!(cost > 0)) return { ok: false, error: "Paid by us: enter the delivery charge we pay the driver." };
  return {
    ok: true,
    record: { deliveryPaidBy: "us", deliveryCostByUs: Math.round(((Number(previousCost) || 0) + cost) * 100) / 100, deliveryCostBy: actorName },
  };
}
