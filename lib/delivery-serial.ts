/**
 * Checking a scanned serial-number barcode against the serial numbers recorded on a bill.
 * Used when the delivery boy scans (so a wrong product is refused at once) and again when the photos are saved.
 */

import { serialFromQr } from "@/lib/audit-scan";

const norm = (s: string) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Every serial number written on the bill's items (a line may hold several, separated by commas, spaces or new
 * lines). A line written with spaces inside one serial ("U48102 I557 18178", as printed under a Bajaj QR code) is
 * also kept joined up.
 */
export function serialsOnBill(items: any[] | undefined | null): string[] {
  return (items || [])
    .flatMap((it: any) => {
      const raw = String(it?.serialNumber || "");
      const parts = raw.split(/[,;\n\s]+/);
      const joined = /[,;\n]/.test(raw) ? [] : [raw];
      return [...parts, ...joined];
    })
    .map(norm)
    .filter(Boolean)
    .filter((v, i, all) => all.indexOf(v) === i);
}

/**
 * `billHasSerials` is false when the bill records no serial number, so there is nothing to match against.
 * `matched` is true when the scanned code is one of them: the same letters and digits, or (6+ characters) one
 * inside the other, because a sticker barcode sometimes carries a prefix. A QR code is read as the whole text and as
 * the serial number inside it (a link's last part, ?sn=, "SN: ...", owner 2026-11-22).
 */
export function checkSerialOnBill(scanned: string, items: any[] | undefined | null): { billHasSerials: boolean; matched: boolean } {
  // Letter O and zero, letter I and one, look alike: a serial typed on the bill with the other one still matches
  // (owner, 2026-11-20: bill "A65PIZ5CYP0FZ5R" with a zero, Havells barcode "...A65PIZ5CYPOFZ5R" with the letter O).
  const alike = (s: string) => s.replace(/O/g, "0").replace(/I/g, "1");
  const wanted = [...new Set([norm(scanned), norm(serialFromQr(scanned))].filter(Boolean).map(alike))];
  const onBill = serialsOnBill(items).map(alike);
  if (onBill.length === 0) return { billHasSerials: false, matched: false };
  const matched = onBill.some((b) => wanted.some((w) => b === w || (b.length >= 6 && w.length >= 6 && (w.includes(b) || b.includes(w)))));
  return { billHasSerials: true, matched };
}
