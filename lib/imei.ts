/**
 * IMEI numbers on a mobile's bill line (owner, 2026-11-21): compulsory for a mobile, one per phone, printed on the
 * bill with the serial number. No imports: used on the billing form, the server and the tests.
 */

/** The 15-digit IMEIs in a text (typed, or scanned from the box: "IMEI1: 868372071234567 / IMEI2: ..."). */
export function imeisIn(text: any): string[] {
  const found = String(text || "").match(/(?<!\d)\d{15}(?!\d)/g) || [];
  return [...new Set(found)];
}

/** What is wrong with a mobile line's IMEIs, or "" when they are fine: one 15-digit IMEI per phone, none twice. */
export function imeiProblem(line: { name?: any; qty?: any; imei?: any }, otherLinesImeis: string[] = []): string {
  const name = String(line?.name || "this phone");
  const qty = Math.max(1, Number(line?.qty) || 1);
  const list = imeisIn(line?.imei);
  if (list.length === 0) return `Enter the IMEI number of "${name}" (15 digits, on the box or dial *#06#).`;
  if (list.length < qty) return `"${name}": quantity ${qty} needs ${qty} IMEI numbers (${list.length} entered).`;
  const twice = list.find((i) => otherLinesImeis.includes(i));
  if (twice) return `IMEI ${twice} is on this bill twice.`;
  return "";
}

/** How the IMEIs are saved on the line: "868372071234567, 868372071234568". */
export const imeiText = (text: any) => imeisIn(text).join(", ");

/** A real IMEI: 15 digits whose last digit is the Luhn check digit (a typed IMEI with a wrong digit is refused). */
export function isValidImei(value: any): boolean {
  const d = String(value || "").replace(/\D/g, "");
  if (!/^\d{15}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let n = Number(d[i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/** The IMEI in a scanned / typed text (the first valid one), or "" when there is none (owner, 2026-11-23: the Mobile audit takes only the IMEI). */
export function imeiOf(text: any): string {
  return imeisIn(text).find(isValidImei) || "";
}
