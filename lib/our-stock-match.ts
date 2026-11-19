import { itemModelKeys, modelKeysFromText, compactModelKey } from "@/lib/vsp-import";

/**
 * Ashoka Enterprises' own stock of a model on the supplier's daily stock sheet (owner, 2026-11-19), so the New Stock &
 * Orders page shows "Ashoka Enterprises stock: 2 · Showroom 2 · Godown 0" under the supplier's "6 available".
 * Our product is found by the supplier's VP code first (our VP code, product code or supplier codes, or a VP code
 * written in the name: "VP0013552 - AQUAGUARD ENRICH"), else by the model in the names. A model listed twice in our
 * product list has its stock added together. Total = the product's stock (currentStock, showroom + godown).
 */
export interface OurStock {
  total: number;
  showroom: number;
  godown: number;
  products: string[];
}

const up = (v: any) => String(v || "").trim().toUpperCase();

export function buildOurStockIndex(items: any[]) {
  const byCode = new Map<string, any[]>();
  const byModel = new Map<string, any[]>();
  const add = (m: Map<string, any[]>, k: string, it: any) => {
    if (!k) return;
    const list = m.get(k) || [];
    if (!list.includes(it)) list.push(it);
    m.set(k, list);
  };
  for (const it of items || []) {
    if (it?.status === "inactive") continue;
    for (const c of [it.vpCode, it.code, ...(Array.isArray(it.supplierCodes) ? it.supplierCodes : [])]) add(byCode, up(c), it);
    for (const c of String(it.name || "").toUpperCase().match(/VP\d{6,8}/g) || []) add(byCode, c, it);
    for (const k of itemModelKeys(it.name)) add(byModel, k, it);
  }

  return (supplierItem: { itemCode?: string; description?: string }): OurStock | null => {
    const byItsCode = byCode.get(up(supplierItem.itemCode)) || [];
    const keys = new Set<string>([...modelKeysFromText(supplierItem.description), compactModelKey(supplierItem.description)].filter(Boolean));
    const byItsModel = new Set<any>();
    for (const k of keys) for (const it of byModel.get(k) || []) byItsModel.add(it);
    // The VP code decides; a copy of the same model that carries no VP code of its own is added to it.
    const hasNoVpCode = (it: any) => !/^VP\d{6,8}$/.test(up(it.vpCode)) && !/VP\d{6,8}/.test(up(it.name));
    const found =
      byItsCode.length > 0 ? [...byItsCode, ...[...byItsModel].filter((it) => !byItsCode.includes(it) && hasNoVpCode(it))] : [...byItsModel];
    if (found.length === 0) return null;
    const out: OurStock = { total: 0, showroom: 0, godown: 0, products: [] };
    for (const it of found) {
      const total = Number(it.currentStock) || 0;
      const godown = Number(it.godownStock) || 0;
      const showroom = it.showroomStock !== undefined && it.showroomStock !== null ? Number(it.showroomStock) || 0 : Math.max(0, total - godown);
      out.total += total;
      out.showroom += showroom;
      out.godown += godown;
      out.products.push(String(it.name || ""));
    }
    return out;
  };
}
