/**
 * Products whose stock has fewer saved serial / IMEI numbers than pieces (owner, 2026-11-25): listed so the missing
 * serial numbers can be added. Used on the server and in the tests.
 */
import { imeiOf } from "@/lib/imei";

export interface MissingRow {
  itemId: string;
  name: string;
  vpCode: string;
  category: string;
  brand: string;
  stock: number;
  saved: number;
  missing: number;
  mobile: boolean;
}

/** Every product in stock with fewer saved (available) serial numbers than its stock, most missing first. */
export function missingRows(
  items: { _id: any; name?: any; vpCode?: any; code?: any; category?: any; brand?: any; currentStock?: any; mobile?: boolean }[],
  savedByItem: Map<string, number>
): MissingRow[] {
  const rows: MissingRow[] = [];
  for (const it of items) {
    const stock = Math.max(0, Math.floor(Number(it.currentStock) || 0));
    if (stock <= 0) continue;
    const id = String(it._id);
    const saved = savedByItem.get(id) || 0;
    if (saved >= stock) continue;
    rows.push({
      itemId: id,
      name: String(it.name || ""),
      vpCode: String(it.vpCode || it.code || ""),
      category: String(it.category || ""),
      brand: String(it.brand || ""),
      stock,
      saved,
      missing: stock - saved,
      mobile: !!it.mobile,
    });
  }
  return rows.sort((a, b) => b.missing - a.missing || a.name.localeCompare(b.name));
}

/**
 * The serial numbers typed / scanned for one product, cleaned: upper case, no spaces, none twice. A phone takes only a
 * valid IMEI (15 digits with its check digit). Returns the good ones and why the others were refused.
 */
export function cleanNewSerials(list: any[], mobile: boolean): { good: string[]; refused: string[] } {
  const good: string[] = [];
  const refused: string[] = [];
  for (const raw of list || []) {
    const text = String(raw || "").trim();
    if (!text) continue;
    const code = mobile ? imeiOf(text) : text.toUpperCase().replace(/\s+/g, "");
    if (mobile && !code) {
      refused.push(`${text}: not a valid IMEI (15 digits)`);
      continue;
    }
    if (!mobile && code.length < 6) {
      refused.push(`${text}: too short for a serial number`);
      continue;
    }
    if (good.includes(code)) continue;
    good.push(code);
  }
  return { good, refused };
}
