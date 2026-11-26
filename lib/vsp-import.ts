import * as XLSX from "xlsx";
import { isOutdoorUnit } from "@/lib/ac-pair";

/**
 * Brand price-list sheets (e.g. "LG Price List_Oct 26.xlsx") carry one tab per
 * product family. Each tab has a header row with a "Sap code" column, one or two
 * "Model" columns, a "New V+NLC" column and a "New VSP" column. This reads every
 * tab and matches its rows to catalog products so that the VSP is updated:
 *
 *   New VSP   → the product's VSP
 *   New V+NLC → the product's V+NLC (`vNlc`, owner 2026-11-26: the salesman's price is V+NLC + 25%); NOT the
 *               purchase price, which changes only through a purchase entry (owner's decision, 2026-11-17)
 *   MOP       → the product's MOP, when the tab has a MOP column
 *
 * A tab with no VSP column ("LG Panel 2025") updates nothing. MRP, DP, Store
 * Landing and every other field are left alone.
 *
 * The sheet's Sap code (VP0009918) is the brand's own number and does not match
 * the catalog's generated VP code (VP-DWXD9S7054), so a product is recognised by
 * its model number: the sheet says "55UA83006LA", the catalog names the product
 * "55UA83006LA.ATR-LG". Both are reduced to the base model before the first dot.
 */

export interface VspSheetRow {
  sheet: string;
  rowNumber: number;
  sapCode: string;
  /** Every code the row carries (Sap code, VP CODE, Material code) that a product may be stored under. */
  codes: string[];
  /** Model as written in the sheet (the fullest form available). */
  model: string;
  /** Every base model this row can be recognised by. */
  modelKeys: string[];
  /** New VSP, or null when the tab or row has none. */
  vsp: number | null;
  /** New V+NLC (the landing cost), or null when the tab or row has none. */
  cost: number | null;
  /** MOP, or null when the tab or row has none. */
  mop?: number | null;
}

export interface VspSheetNote {
  sheet: string;
  message: string;
}

const clean = (value: any) => String(value ?? "").replace(/\s+/g, " ").trim();

/** "GL-B257JPZ3.DSS" → "GLB257JPZ3": the model up to the first dot, letters and digits only. */
export function baseModelKey(value: any): string {
  const text = clean(value).toUpperCase();
  if (!text) return "";
  const beforeDot = text.split(".")[0];
  // A catalog name can carry words after the model ("ABC123 LG LED"); the model
  // itself never contains a space or a bracket.
  const firstToken = beforeDot.split(/[\s(]/)[0];
  return firstToken.replace(/[^A-Z0-9]/g, "");
}

function toNumber(value: any): number {
  if (typeof value === "number") return value;
  const n = Number(clean(value).replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
}

/** A positive price rounded to paise, or null for a blank / dash / zero cell. */
function toPrice(value: any): number | null {
  const n = toNumber(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

const formatPrice = (n: number | null) => (n === null ? "-" : String(n));

// The column holding the model number. LG sheets call it "Model"; other brands'
// sheets (e.g. Aisen) call it "Product" or "Model No.". A tab's "Model" columns
// are used when it has any, the other names only when it has none.
const MODEL_HEADER = /^model$/i;
// V-Guard's sheet spells it "MODAL" (Stabilizer tab) and calls it "SKU Name" (battery tab).
// Bajaj / Havells call it "Model Name", LG's DF tab "Models" (owner, 2026-11-26: every sheet's V+NLC is read).
const MODEL_HEADER_FALLBACK = /^(model\s*(no\.?|number|code|name)|models|modal|product|product\s*(code|model)|item\s*code|sku(\s*name)?)$/i;
// Some sheets (e.g. Voltas) have no model column at all, only the brand's own
// description ("VOLTAS CVF191SA3-P-GE"); the model is read out of that text.
// "Product Description" (Carrier), "Model Description" (Voltas Commercial), "Item Description" (Bajaj cooler).
const DESCRIPTION_HEADER = /^((material|product|model|item)\s*)?desc(ription)?$/i;
const isModelHeader = (c: string) => MODEL_HEADER.test(c) || MODEL_HEADER_FALLBACK.test(c) || DESCRIPTION_HEADER.test(c);
// Some tabs (e.g. Lloyd washing machines and refrigerators) have no model column, only the brand's material code
// ("GLWS705ARDVG"), which is the model. Used only when a tab has none of the columns above.
const MATERIAL_HEADER = /^material(\s*code)?$/i;
// JBL's sheet has only the "SKU Code" ("JBLSB590BLKIN"): the model, used only when a tab has none of the columns above.
const SKU_HEADER = /^sku\s*code$/i;

/**
 * Model numbers found in free text: every word that has both letters and digits and
 * is long enough to be a model ("VOLTAS CVF191SA3-P-GE" -> CVF191SA3PGE). A leading
 * "VOLTAS-" is dropped, and a word is never cut short, so two variants of one model
 * ("-P-GE" and "-A") are never taken for each other.
 */
/**
 * A model written with spaces ("VG 400", "VT 12V - 165", "VND 400 Plus", as on V-Guard's sheet): the whole model with
 * the spaces and dashes taken out ("VG400", "VT12V165"), kept when it has letters and digits and 5+ characters.
 */
export function compactModelKey(value: any): string {
  const key = clean(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return key.length >= 5 && /[A-Z]/.test(key) && /\d/.test(key) ? key : "";
}

export function modelKeysFromText(value: any): string[] {
  const keys = new Set<string>();
  for (const word of clean(value).toUpperCase().split(/[\s()/,]+/)) {
    const beforeDot = word.split(".")[0].replace(/^[A-Z]+-(?=[A-Z0-9]*\d)/, (m) => (/^(VOLTAS|AISEN|LG)-$/.test(m) ? "" : m));
    // A catalog name often ends with the brand's material code ("CVF320DA4-P2-PL-5211307-"): the model is also known without it.
    for (const candidate of [beforeDot, beforeDot.replace(/-\d{6,8}-?$/, "")]) {
      const key = candidate.replace(/[^A-Z0-9]/g, "");
      if (key.length >= 5 && /[A-Z]/.test(key) && /\d/.test(key)) keys.add(key);
    }
  }
  return Array.from(keys);
}

export function parseVspWorkbook(data: Buffer | ArrayBuffer | Uint8Array): { rows: VspSheetRow[]; notes: VspSheetNote[] } {
  const workbook = XLSX.read(data, { type: "buffer" });
  const rows: VspSheetRow[] = [];
  const notes: VspSheetNote[] = [];

  for (const sheet of workbook.SheetNames) {
    const grid: any[][] = XLSX.utils.sheet_to_json(workbook.Sheets[sheet], { header: 1, defval: "", blankrows: false });

    // The header is the first row that names a model column ("Model", or
    // "Product" / "Model No."); a tab without one is reported, not guessed at.
    let headerIndex = grid.findIndex((r) => r.some((c) => isModelHeader(clean(c))));
    if (headerIndex < 0) headerIndex = grid.findIndex((r) => r.some((c) => MATERIAL_HEADER.test(clean(c))));
    if (headerIndex < 0) headerIndex = grid.findIndex((r) => r.some((c) => SKU_HEADER.test(clean(c))));
    if (headerIndex < 0) {
      notes.push({ sheet, message: `Sheet "${sheet}" was skipped: it has no "Model" or "Product" column.` });
      continue;
    }
    const header = grid[headerIndex].map(clean);
    const vspIndex = header.findIndex((c) => /\bvsp\b/i.test(c));
    // "New V+NLC" / "NEW V+NLC" — the store's landing cost from the brand.
    const costIndex = vnlcColumn(header);
    // "MOP" / "Oct MOP" (mobile FOFO, Eureka, Faber sheets).
    const mopIndex = header.findIndex((c) => /\bmop\b/i.test(c));
    if (vspIndex < 0 && costIndex < 0) {
      notes.push({ sheet, message: `Sheet "${sheet}" was skipped: it has neither a "New V+NLC" nor a "New VSP" column.` });
      continue;
    }
    if (vspIndex < 0) {
      notes.push({ sheet, message: `Sheet "${sheet}" has no "New VSP" column, so nothing is updated from it (the purchase price changes only through a purchase entry).` });
    } else if (costIndex < 0) {
      notes.push({ sheet, message: `Sheet "${sheet}" has no "New V+NLC" column, so only VSPs are taken from it.` });
    }
    let modelIndexes = header.map((c, i) => (MODEL_HEADER.test(c) ? i : -1)).filter((i) => i >= 0);
    if (modelIndexes.length === 0) {
      modelIndexes = header.map((c, i) => (MODEL_HEADER_FALLBACK.test(c) ? i : -1)).filter((i) => i >= 0);
    }
    const descIndexes = header.map((c, i) => (DESCRIPTION_HEADER.test(c) ? i : -1)).filter((i) => i >= 0);
    if (modelIndexes.length === 0 && descIndexes.length === 0) {
      modelIndexes = header.map((c, i) => (MATERIAL_HEADER.test(c) ? i : -1)).filter((i) => i >= 0);
    }
    if (modelIndexes.length === 0 && descIndexes.length === 0) {
      modelIndexes = header.map((c, i) => (SKU_HEADER.test(c) ? i : -1)).filter((i) => i >= 0);
    }
    const sapIndex = header.findIndex((c) => /sap\s*code/i.test(c) || /^vp\s*code$/i.test(c));
    const codeIndexes = header
      // "Item No." holds the VP code on V-Guard's sheet (VP0005176).
      .map((c, i) => (/sap\s*code|^vp\s*code$|^material\s*code$|^item\s*no\.?$/i.test(c) ? i : -1))
      .filter((i) => i >= 0);
    // A tab whose first column holds VP codes under a wrong heading ("Status"): read that column as the code column.
    if (!codeIndexes.some((i) => /sap\s*code|^vp\s*code$/i.test(header[i]))) {
      const firstCells = grid.slice(headerIndex + 1).map((r) => clean(r[0]).toUpperCase()).filter(Boolean);
      if (firstCells.length >= 3 && firstCells.filter((v) => /^VP\d{6,8}$/.test(v)).length >= firstCells.length * 0.5 && !codeIndexes.includes(0)) {
        codeIndexes.push(0);
      }
    }

    for (let i = headerIndex + 1; i < grid.length; i++) {
      const row = grid[i];
      const models = modelIndexes.map((idx) => clean(row[idx])).filter(Boolean);
      const descriptions = descIndexes.map((idx) => clean(row[idx])).filter(Boolean);
      if (models.length === 0 && descriptions.length === 0) continue;
      // A header repeated further down the tab is not a product.
      if ([...models, ...descriptions].every((m) => isModelHeader(m))) continue;

      const vsp = vspIndex >= 0 ? toPrice(row[vspIndex]) : null;
      const cost = costIndex >= 0 ? toPrice(row[costIndex]) : null;
      const mop = mopIndex >= 0 ? toPrice(row[mopIndex]) : null;
      const model = [...models, ...descriptions].sort((a, b) => b.length - a.length)[0];
      if (vsp === null && cost === null) {
        notes.push({ sheet, message: `${model} (sheet "${sheet}", row ${i + 1}) was skipped: it has no V+NLC or VSP value.` });
        continue;
      }

      // A bare model like "15/15" or "50" says little; it is only used when the row has no description to read a model from.
      // The first word of a model written with spaces ("PRIME 1250 MiLi" -> "PRIME") is only a model when it has a digit;
      // a bare word would match every product starting with it.
      const fromModels = models
        .map((m) => ({ m, k: baseModelKey(m) }))
        .filter(({ m, k }) => k.length >= 3 && (descriptions.length === 0 || (/[A-Z]/.test(k) && /\d/.test(k) && k.length >= 5)) && (!/\s/.test(m.trim()) || /\d/.test(k)))
        .map(({ k }) => k);
      const fromDescriptions = descriptions.flatMap(modelKeysFromText);
      // A model with spaces also as one word ("VT 12V - 165" -> "VT12V165"), matched with the catalog name the same way.
      const fromCompact = models.filter((m) => /\s/.test(m)).map(compactModelKey).filter(Boolean);
      const modelKeys = Array.from(new Set([...fromModels, ...fromDescriptions, ...fromCompact]));
      const codes = codeIndexes.map((idx) => clean(row[idx])).filter((c) => !/^[-–]?$/.test(c));
      // A short phone model ("S2(8+256G)") has no model key but is still matched as a phone (phoneKey).
      if (modelKeys.length === 0 && codes.length === 0 && !phoneKey(model)) continue;

      const sapCode = sapIndex >= 0 ? clean(row[sapIndex]) : "";
      rows.push({
        sheet,
        rowNumber: i + 1,
        sapCode: /^[-–]?$/.test(sapCode) ? "" : sapCode,
        codes,
        model,
        modelKeys,
        vsp,
        cost,
        mop,
      });
    }
  }

  return { rows, notes };
}

/**
 * The V+NLC column of a tab. Some tabs have two ("Current V+NLC" and "NEW V+NLC FROM 1ST DEC"; "New V+NLC" and
 * "Diwali Special V+NLC"): the new / revised one is taken, never a "current" or special-offer one when there is
 * another; a tab with only a special one ("Special V+NLC till 30th Nov") uses it.
 */
export function vnlcColumn(header: string[]): number {
  const all = header.map((c, i) => (/v\s*\+\s*nl/i.test(c) ? i : -1)).filter((i) => i >= 0);
  if (all.length <= 1) return all[0] ?? -1;
  const plain = all.filter((i) => !/current|diwali|special|till/i.test(header[i]));
  const pick = plain.find((i) => /new|revised|from/i.test(header[i])) ?? plain[0];
  return pick ?? all[0];
}

/**
 * The fields a price-sheet update writes on one product: the VSP (with when / by whom / from which sheet), the V+NLC
 * and the MOP. Never the purchase price (see the top of this file).
 */
export function priceUpdateSet(
  u: { newVsp: number | null; newVnlc?: number | null; newMop?: number | null },
  by: string,
  from: string
): Record<string, any> {
  const set: Record<string, any> = {};
  if (u.newVsp !== null) {
    set.vsp = u.newVsp;
    set.vspUpdatedAt = new Date();
    set.vspUpdatedBy = by;
    set.vspUpdatedFrom = from;
  }
  if (u.newVnlc !== null && u.newVnlc !== undefined) set.vNlc = u.newVnlc;
  if (u.newMop !== null && u.newMop !== undefined) set.mop = u.newMop;
  return set;
}

export interface VspMatchResult {
  /**
   * Products with at least one price changing. A `new*` value is null when that
   * price is not changing (not in the sheet, or already the same).
   */
  updates: {
    itemId: string;
    name: string;
    code: string;
    model: string;
    sheet: string;
    oldCost: number;
    newCost: number | null;
    oldVsp: number;
    newVsp: number | null;
    oldVnlc?: number;
    newVnlc?: number | null;
    oldMop?: number;
    newMop?: number | null;
  }[];
  /** Products found, already on these prices. */
  unchanged: { itemId: string; name: string; model: string; sheet: string; cost: number | null; vsp: number | null }[];
  /** Sheet rows with no product in the catalog. */
  notAdded: { model: string; sapCode: string; sheet: string; cost: number | null; vsp: number | null; message: string }[];
  /** Sheet rows left out, with the reason. */
  skipped: { model: string; sheet: string; message: string }[];
}

const samePrice = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * Every model number a catalog product's name could carry. The first word is
 * the model for most names ("55UA83006LA.ATR-LG"), but some put the brand
 * first ("AISEN A43FDS962- AISEN") or glue it on ("A32HDS623-AISEN LED"), so
 * each word is tried too — kept only when it has both letters and digits and
 * is long enough to be a model, never a plain word like "AISEN" or "LED".
 */
export function itemModelKeys(name: any): string[] {
  const keys = new Set<string>();
  const first = baseModelKey(name);
  if (first) keys.add(first);
  for (const k of modelKeysFromText(name)) keys.add(k);
  // The whole name without its "- BRAND" ending, as one word: "VT 12V - 165- V-GUARD" -> "VT12V165" (matches a sheet
  // model written with spaces, see compactModelKey).
  const withoutSuffix = clean(name).replace(/\s*-\s*[A-Za-z][A-Za-z\s-]*$/, "");
  const compact = compactModelKey(withoutSuffix);
  if (compact) keys.add(compact);
  // ...or a brand written last without the dash: "PRIME 2250 MILI V-GUARD" -> "PRIME2250MILI".
  const lastWordBrand = clean(name).replace(/\s+[A-Za-z]+-[A-Za-z]+$/, "");
  const compact2 = lastWordBrand !== clean(name) ? compactModelKey(lastWordBrand) : "";
  if (compact2) keys.add(compact2);
  for (const word of clean(name).toUpperCase().split(/[\s()/,]+/)) {
    const beforeDot = word.split(".")[0];
    // "A32HDS623-AISEN" → also "A32HDS623": a trailing "-BRAND" (letters only).
    const withoutBrand = beforeDot.replace(/-[A-Z]+$/, "");
    for (const candidate of [beforeDot, withoutBrand]) {
      const key = candidate.replace(/[^A-Z0-9]/g, "");
      if (key.length >= 5 && /[A-Z]/.test(key) && /\d/.test(key)) keys.add(key);
    }
  }
  return Array.from(keys);
}


/**
 * A phone in a price sheet ("Y31 5G(6+256G)", "realme 16 Pro+ 5G (8GB+128GB)", "F33 Pro 5G CPH2835 8+256GB") and in
 * the catalog ("VIVO Y31 5G DIAMOND GREEN 6/256GB", "OPPO F33 PRO 5G CPH2835 INDIA 256GB 8GB STARRY") are written
 * differently; they are the same phone when the RAM, the storage and the model words (those with a digit, plus Pro /
 * Plus / FE / Ultra ...) are the same. The colour, "5G", "India" and the RMX / CPH code are left out (owner,
 * 2026-11-26: every sheet's V+NLC is used).
 */
const PHONE_WORDS = new Set(["PRO", "PLUS", "MAX", "ULTRA", "LITE", "FE", "NEO", "POWER", "PRIME", "MINI", "ELITE", "EDGE", "AIR"]);

export function phoneKey(text: any): { ram: number; rom: number; model: string } | null {
  let s = clean(text).toUpperCase();
  let ram = 0;
  let rom = 0;
  const pair = s.match(/(\d{1,4})\s*(?:GB|G)?\s*[+\/]\s*(\d{1,4})\s*(?:GB|G|TB)?/) || s.match(/(\d{1,4})\s*GB\s*[\s,\/]\s*(\d{1,4})\s*GB/);
  if (pair) {
    const [a, b] = [Number(pair[1]), Number(pair[2])].sort((x, y) => x - y);
    if (b < 32 || a > 24) return null;
    ram = a;
    rom = b;
    s = s.replace(pair[0], " ");
  } else {
    const one = s.match(/(\d{2,4})\s*GB/);
    if (!one || Number(one[1]) < 32) return null;
    rom = Number(one[1]);
    s = s.replace(one[0], " ");
  }
  s = s.replace(/([A-Z0-9])\+(?=[\s(]|$)/g, "$1 PLUS ");
  const words = new Set<string>();
  for (const w of s.split(/[^A-Z0-9]+/)) {
    if (!w) continue;
    if (/^[2-5]G$/.test(w) || /^(RMX|CPH|SM)\d+/.test(w) || /^\d{4,}$/.test(w)) continue;
    if (/\d/.test(w) || PHONE_WORDS.has(w)) words.add(w);
  }
  if (words.size === 0) return null;
  return { ram, rom, model: Array.from(words).sort().join(" ") };
}

/** The brand a phone row belongs to: the tab's name ("VIVO"), else the row's first word ("REDMI A7 PRO 5G ..."). */
function phoneBrandOf(row: VspSheetRow): string {
  const tab = clean(row.sheet).toUpperCase();
  const brand = /^[A-Z]+$/.test(tab) && !/^(OTHER|SHEET)/.test(tab) ? tab : clean(row.model).toUpperCase().split(/\s+/)[0] || "";
  return brand === "APPLE" ? "IPHONE" : brand;
}

export function matchVspRows(rows: VspSheetRow[], items: any[]): VspMatchResult {
  const itemsByModel = new Map<string, any[]>();
  const itemsByCode = new Map<string, any>();
  for (const item of items) {
    for (const key of itemModelKeys(item.name)) {
      const list = itemsByModel.get(key) || [];
      if (!list.includes(item)) itemsByModel.set(key, [...list, item]);
    }
    // The brand's 7-digit material code is often part of the catalog name ("...-5211307- VOLTAS").
    const nameCodes = String(item.name || "").match(/(?<!\d)\d{7}(?!\d)/g) || [];
    for (const code of [item.code, item.vpCode, ...(Array.isArray(item.supplierCodes) ? item.supplierCodes : []), ...nameCodes]) {
      const c = clean(code).toUpperCase();
      if (c) itemsByCode.set(c, item);
    }
  }

  const result: VspMatchResult = { updates: [], unchanged: [], notAdded: [], skipped: [] };
  const decided = new Map<string, { cost: number | null; vsp: number | null; mop: number | null; sheet: string }>();

  for (const row of rows) {
    const matched = new Map<string, any>();
    for (const code of row.codes.length > 0 ? row.codes : row.sapCode ? [row.sapCode] : []) {
      const byCode = itemsByCode.get(code.toUpperCase());
      if (byCode) matched.set(String(byCode._id), byCode);
    }
    for (const key of row.modelKeys) {
      for (const item of itemsByModel.get(key) || []) matched.set(String(item._id), item);
    }

    // A phone written differently in the sheet and the catalog: same brand, RAM, storage and model words.
    if (matched.size === 0) {
      const pk = phoneKey(row.model);
      const brand = pk ? phoneBrandOf(row) : "";
      if (pk && brand) {
        for (const item of items) {
          const ik = phoneKey(item.name);
          if (!ik || ik.ram !== pk.ram || ik.rom !== pk.rom || ik.model !== pk.model) continue;
          if (!`${item.brand || ""} ${item.name || ""}`.toUpperCase().includes(brand)) continue;
          matched.set(String(item._id), item);
        }
      }
    }

    if (matched.size === 0) {
      result.notAdded.push({
        model: row.model,
        sapCode: row.sapCode,
        sheet: row.sheet,
        cost: row.cost,
        vsp: row.vsp,
        message: `Product not added: ${row.model} is not in the product list, so its prices were not updated.`,
      });
      continue;
    }

    for (const item of matched.values()) {
      const itemId = String(item._id);
      // An AC outdoor unit (billed at ₹1): the sheet's VSP is the whole AC's and belongs on the indoor unit.
      if (isOutdoorUnit(item)) {
        result.skipped.push({ model: row.model, sheet: row.sheet, message: `${item.name}: outdoor unit, VSP not set on it (the AC's VSP goes on the indoor unit).` });
        continue;
      }
      const earlier = decided.get(itemId);
      if (earlier) {
        // The same product listed twice: the first prices in the sheet are kept and
        // a different later price is reported, never silently applied over them.
        if (earlier.cost !== row.cost || earlier.vsp !== row.vsp || earlier.mop !== (row.mop ?? null)) {
          result.skipped.push({
            model: row.model,
            sheet: row.sheet,
            message: `${row.model} appears again in sheet "${row.sheet}" (V+NLC ${formatPrice(row.cost)}, VSP ${formatPrice(
              row.vsp
            )}); the first values (V+NLC ${formatPrice(earlier.cost)}, VSP ${formatPrice(earlier.vsp)}, sheet "${earlier.sheet}") were used.`,
          });
        }
        continue;
      }
      decided.set(itemId, { cost: row.cost, vsp: row.vsp, mop: row.mop ?? null, sheet: row.sheet });

      const oldCost = Number(item.purchasePrice) || 0;
      const oldVsp = Number(item.vsp) || 0;
      // The sheet never changes the purchase price (see the top of this file).
      const newCost: number | null = null;
      const newVsp = row.vsp !== null && !samePrice(oldVsp, row.vsp) ? row.vsp : null;
      // The V+NLC and MOP are kept on the product (not the purchase price).
      const oldVnlc = Number(item.vNlc) || 0;
      const newVnlc = row.cost !== null && !samePrice(oldVnlc, row.cost) ? row.cost : null;
      const oldMop = Number(item.mop) || 0;
      const rowMop = row.mop ?? null;
      const newMop = rowMop !== null && !samePrice(oldMop, rowMop) ? rowMop : null;

      if (newCost === null && newVsp === null && newVnlc === null && newMop === null) {
        result.unchanged.push({ itemId, name: item.name, model: row.model, sheet: row.sheet, cost: row.cost, vsp: row.vsp });
      } else {
        result.updates.push({
          itemId,
          name: item.name,
          code: item.code || item.vpCode || "",
          model: row.model,
          sheet: row.sheet,
          oldCost,
          newCost,
          oldVsp,
          newVsp,
          oldVnlc,
          newVnlc,
          oldMop,
          newMop,
        });
      }
    }
  }

  return result;
}
