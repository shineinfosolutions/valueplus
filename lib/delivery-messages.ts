/**
 * Out for Delivery WhatsApp messages (owner, 2026-11-19): one to the customer (products, driver, OTP, tracking link)
 * and one to the driver (customer name, mobile, address, products with quantity, map link). The driver never gets
 * the OTP: the customer gives it only after checking the goods. No imports: used on the screens and in tests.
 */

export interface DispatchInfo {
  invoiceNumber: string;
  customerName?: string;
  customerPhone?: string;
  address?: string;
  items: { itemName?: string; quantity?: number }[];
  driverName?: string;
  driverPhone?: string;
  vehicleNo?: string;
  otp?: string;
  trackUrl: string;
}

/** "Voltas AC 1.5 Ton x1" lines, one per product. */
export function productLines(items: DispatchInfo["items"]): string[] {
  return (items || [])
    .filter((it) => String(it?.itemName || "").trim())
    .map((it) => `• ${String(it.itemName).trim()} x${Number(it.quantity) || 1}`);
}

export function customerDispatchMessage(d: DispatchInfo): string {
  const products = productLines(d.items);
  return [
    `🚚 *VALUE PLUS - Out For Delivery Notification*`,
    ``,
    `Hello *${d.customerName || "Customer"}*,`,
    `Your Value Plus order *#${d.invoiceNumber}* is out for delivery.`,
    ...(products.length ? [``, `📦 *Products*:`, ...products] : []),
    ``,
    `👤 *Driver*: ${d.driverName || "—"}`,
    `📞 *Driver Mobile*: ${d.driverPhone || "—"}`,
    ...(d.vehicleNo ? [`🚗 *Vehicle No*: ${d.vehicleNo}`] : []),
    ...(d.otp
      ? [``, `🔑 *Delivery OTP*: *${d.otp}*`, `*(Share it with the delivery person only after you have inspected the goods)*`]
      : []),
    ``,
    `🌐 *Track Live Status*:`,
    d.trackUrl,
    ``,
    `— *VALUE PLUS* (रिश्ता विश्वास का)`,
  ].join("\n");
}

export function driverDispatchMessage(d: DispatchInfo): string {
  const products = productLines(d.items);
  const address = String(d.address || "").trim();
  return [
    `🚚 *VALUE PLUS - Delivery*`,
    `Bill: *#${d.invoiceNumber}*`,
    ``,
    `👤 *Customer*: ${d.customerName || "—"}`,
    `📞 *Mobile*: ${d.customerPhone || "—"}`,
    `📍 *Address*: ${address || "—"}`,
    ...(address ? [`🗺️ Map: https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`] : []),
    ``,
    `📦 *Products*:`,
    ...(products.length ? products : ["—"]),
    ``,
    `Take the OTP from the customer only after they have checked the goods.`,
  ].join("\n");
}
