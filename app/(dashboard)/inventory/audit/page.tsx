"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PageShell } from "@/components/shared/page-shell";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ClipboardCheck, Search, CheckCircle2, ShieldCheck, Radio, Smartphone, Tv, Printer } from "lucide-react";
import { toast } from "sonner";
import { useBranch } from "@/context/BranchContext";
import { ExportMenu } from "@/components/shared/ExportMenu";
import { ProductLedgerModal } from "@/components/ProductLedgerModal";
import { useLive } from "@/components/providers/RealtimeProvider";
import { placesOfAudit } from "@/lib/audit-locations";
import { isSoldLine } from "@/lib/audit-sold";
import { appConfirm, appPrompt } from "@/components/shared/AppDialogs";
import { imeiOf, isValidImei } from "@/lib/imei";
import { auditReportMessage } from "@/lib/audit-report";
import { scanPlacesFor, isScanAudit, scanLocations, type ScanPlace } from "@/lib/audit-scan";
import { BarcodeScanner } from "@/components/shared/BarcodeScanner";

const PAGE_SIZE = 100;

type AuditKindUI = "all" | "mobile" | "electronic";
const KIND_LABEL: Record<string, string> = { mobile: "Mobile", electronic: "Electronic", all: "All products" };

/** Brand and category of an audit line, for grouping like the paper Stock Status Report. */
const brandOf = (i: any) => String(i.brand || "").trim() || "Unbranded";
const catOf = (i: any) => String(i.category || "").trim() || "General";
const byBrandCat = (a: any, b: any) =>
  brandOf(a).localeCompare(brandOf(b)) || catOf(a).localeCompare(catOf(b)) || String(a.productName).localeCompare(String(b.productName));

/** Print a finished audit in the layout of the paper Stock Status Report (brand / category rows with totals). */
function printAudit(detail: any) {
  const esc = (v: any) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
  const items = [...(detail.items || [])].sort(byBrandCat);
  const sum = (list: any[], f: (i: any) => number) => list.reduce((t, i) => t + (Number(f(i)) || 0), 0);
  // Mobile audit: Display / Drawer (owner, 2026-11-21); otherwise the five places.
  const PLACES = placesOfAudit(detail);
  const cols = PLACES.length + 4;
  let body = "";
  let lastBrand = "";
  let lastCat = "";
  for (const i of items) {
    if (brandOf(i) !== lastBrand) {
      lastBrand = brandOf(i);
      lastCat = "";
      const list = items.filter((x) => brandOf(x) === lastBrand);
      body += `<tr class="b"><td>${esc(lastBrand)}</td><td class="n">${sum(list, (x) => x.expectedStock)}</td><td colspan="${cols - 2}"></td></tr>`;
    }
    if (catOf(i) !== lastCat) {
      lastCat = catOf(i);
      const list = items.filter((x) => brandOf(x) === lastBrand && catOf(x) === lastCat);
      body += `<tr class="c"><td>${esc(lastCat)}</td><td class="n">${sum(list, (x) => x.expectedStock)}</td><td colspan="${cols - 2}"></td></tr>`;
    }
    const loc = i.locations || {};
    const cells = PLACES.map(({ key }) => `<td class="n">${loc[key] ? esc(loc[key]) : ""}</td>`).join("");
    const counted = i.counted !== false;
    body += `<tr><td>${esc(i.productName)}</td><td class="n">${esc(i.expectedStock)}</td>${cells}<td class="n">${isSoldLine(i) ? "SOLD" : counted ? esc(i.physicalStock) : ""}</td><td class="n">${counted && i.difference ? esc(i.difference > 0 ? "+" + i.difference : i.difference) : ""}</td><td>${esc(i.remarks || "")}</td></tr>`;
  }
  const head = `<tr><th>Description</th><th>Qty</th>${PLACES.map((l) => `<th>${esc(l.label.toUpperCase())}</th>`).join("")}<th>TOTAL</th><th>DIFF</th><th>NOTE</th></tr>`;
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Stock Status Report ${esc(detail.auditDate)}</title>
<style>body{font-family:Arial,sans-serif;font-size:11px;margin:16px}h2{margin:0 0 8px;font-size:15px}table{border-collapse:collapse;width:100%}
th,td{border:1px solid #333;padding:3px 5px;vertical-align:top}th{background:#eee}.n{text-align:right}tr.b td{font-weight:bold;background:#f3f3f3}tr.c td{font-weight:bold}</style></head>
<body><h2>Stock Status Report ${esc(KIND_LABEL[detail.kind] || "")} &nbsp; ${esc(detail.auditDate)}</h2><table><thead>${head}</thead><tbody>${body}</tbody></table>
<script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}

export default function InventoryAuditPage() {
  const queryClient = useQueryClient();
  const { activeLocation } = useBranch();

  const { data: state } = useQuery({
    queryKey: ["auditPending"],
    queryFn: async () => (await fetch("/api/inventory/audit?checkPending=true")).json(),
    meta: { live: ["/api/inventory/audit"] },
  });
  const canAudit = !!state?.canAudit;
  const isAdmin = !!state?.isAdmin;
  const today = state?.todayAudit;
  const todayMobile = state?.todayMobileAudit;
  const todayElectronic = state?.todayElectronicAudit;

  const { data: audits = [], isLoading } = useQuery({
    queryKey: ["audits"],
    queryFn: async () => {
      const json = await (await fetch("/api/inventory/audit")).json();
      return json.success ? json.data : [];
    },
    enabled: !!state && (canAudit || isAdmin),
  });

  // ── Live audit workspace ────────────────────────────────────────────────
  const [open, setOpen] = useState(false);
  const [audit, setAudit] = useState<any | null>(null);
  // What is being typed for a product: its count at each place (Display, Godam, ...) and a note.
  const [draft, setDraft] = useState<Record<string, { loc?: Record<string, string>; note?: string }>>({});
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"all" | "pending" | "mismatch">("pending");
  const [limit, setLimit] = useState(PAGE_SIZE);
  // Open a brand, then one of its categories, to count its products (like the dashboard stock view).
  const [abrand, setAbrand] = useState("all");
  const [acat, setAcat] = useState("all");
  const [busy, setBusy] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // Mobile / Electronic audit: counted only by scanning each piece at the place chosen here (owner, 2026-11-21).
  const scanMode = isScanAudit(audit?.kind);
  // This audit's places: Mobile = Display / Drawer, otherwise the five places.
  const places = placesOfAudit(audit);
  const detailPlaces = (d: any) => placesOfAudit(d);
  const [scanPlace, setScanPlace] = useState<ScanPlace>("display");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lastScan, setLastScan] = useState<{ ok: boolean; text: string; move?: { code: string; fromPid: string } } | null>(null);
  // A scan counted under the wrong model, being moved to the right product (owner, 2026-11-25).
  // Also on a finished audit's report (owner, 2026-11-26).
  const [moveOf, setMoveOf] = useState<{ code: string; fromPid: string; auditId: string; items: any[] } | null>(null);
  const [moveSearch, setMoveSearch] = useState("");
  // "Scan continuously": the camera opens again after every scan (counted or not) until switched off.
  const [continuous, setContinuous] = useState(true);
  // The last code that was not counted: read again while the camera still points at it, it is not repeated.
  const lastRefused = useRef("");
  // An unknown code waiting for "which product is this?".
  const [pickFor, setPickFor] = useState<string | null>(null);
  // The code waiting for "which product" was typed by hand (kept on the scan as "typed").
  const pickManual = useRef(false);
  const [pickSearch, setPickSearch] = useState("");
  const [codesOf, setCodesOf] = useState<string | null>(null);

  const applyLine = (d: any) =>
    setAudit((cur: any) =>
      cur
        ? { ...cur, items: cur.items.map((i: any) => (i.productId === d.productId ? { ...i, scans: d.scans, locations: d.locations, physicalStock: d.physicalStock, difference: d.difference, counted: true, countedBy: "You" } : i)) }
        : cur
    );

  const sendScan = async (code: string, productId?: string, manual = false) => {
    try {
      const json = await (
        await fetch("/api/inventory/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "scan", auditId: audit._id, code, place: scanPlace, ...(productId ? { productId } : {}), ...(manual ? { manual: true } : {}) }),
        })
      ).json();
      if (json.needsProduct) {
        pickManual.current = manual;
        setPickFor(json.code || code);
        setPickSearch("");
        return;
      }
      if (!json.success) {
        const again = lastRefused.current === code;
        lastRefused.current = code;
        setLastScan({ ok: false, text: json.error || "Not counted.", ...(json.already && json.productId && json.code ? { move: { code: json.code, fromPid: json.productId } } : {}) });
        if (!again) toast.error(json.error || "Not counted.");
        if (continuous) setTimeout(() => setScannerOpen(true), again ? 2000 : 1200);
        return;
      }
      lastRefused.current = "";
      applyLine(json.data);
      const placeLabel = places.find((l) => l.key === scanPlace)?.label || scanPlace;
      const sys = Number(json.data.expectedStock) || 0;
      const text = `✓ ${json.data.productName}: ${json.data.physicalStock} of ${sys} counted (+1 at ${placeLabel})${json.data.physicalStock > sys ? " · more than the system" : json.data.physicalStock === sys ? " · all counted" : ""}${json.savedNew ? " · code saved" : ""}`;
      setLastScan({ ok: true, text });
      toast.success(text);
      queryClient.invalidateQueries({ queryKey: ["auditPending"] });
      if (continuous) setTimeout(() => setScannerOpen(true), 600);
    } catch {
      toast.error("Could not save the scan. Check the connection.");
    }
  };

  // The camera cannot read the IMEI (owner, 2026-11-23): type it; it is checked (15 digits, check digit) and saved, so
  // the next scan of that box finds the phone by itself.
  const typeImei = async () => {
    setScannerOpen(false);
    const typed = await appPrompt("Type the IMEI from the box (15 digits, IMEI1):");
    if (typed === null) return;
    const im = typed.replace(/\D/g, "");
    if (!isValidImei(im)) {
      toast.error("That is not a valid IMEI. Check the 15 digits on the box and type it again.");
      return;
    }
    await sendScan(im, undefined, true);
  };

  const removeScan = async (productId: string, code: string) => {
    const json = await (
      await fetch("/api/inventory/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unscan", auditId: audit._id, productId, code }),
      })
    ).json();
    if (!json.success) return toast.error(json.error || "Could not remove the scan.");
    applyLine(json.data);
    toast.success(`Scan ${code} removed.`);
  };

  const openMove = (code: string, fromPid: string, of: any = audit) => {
    setScannerOpen(false);
    setMoveSearch("");
    setMoveOf({ code, fromPid, auditId: String(of?._id || ""), items: of?.items || [] });
  };

  const moveScan = async (toPid: string) => {
    if (!moveOf) return;
    const from = moveOf.items.find((i: any) => i.productId === moveOf.fromPid);
    const to = moveOf.items.find((i: any) => i.productId === toPid);
    if (!(await appConfirm(`Move ${moveOf.code} from "${from?.productName || ""}" to "${to?.productName || ""}"? The IMEI / serial is saved under the new model.`))) return;
    const json = await (
      await fetch("/api/inventory/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "move", auditId: moveOf.auditId, code: moveOf.code, fromProductId: moveOf.fromPid, toProductId: toPid }),
      })
    ).json();
    if (!json.success) return toast.error(json.error || "Could not change the model.");
    if (audit?._id && String(audit._id) === moveOf.auditId) for (const d of json.data || []) applyLine(d);
    if (detail?._id && String(detail._id) === moveOf.auditId) void openDetail(moveOf.auditId);
    queryClient.invalidateQueries({ queryKey: ["auditPending"] });
    toast.success(`✓ ${moveOf.code} is now counted under ${to?.productName || "the new model"}.`);
    setLastScan(null);
    setMoveOf(null);
  };

  const loadAudit = async (id: string) => {
    const json = await (await fetch(`/api/inventory/audit?id=${id}`)).json();
    if (json.success) setAudit(json.data);
  };

  const startAudit = async (kind: AuditKindUI = "electronic") => {
    setBusy(true);
    try {
      const itemsJson = await (await fetch(`/api/items?warehouse=${encodeURIComponent(activeLocation?.name || "")}`)).json();
      const productIds = itemsJson.success ? itemsJson.data.map((i: any) => i._id) : [];
      const res = await fetch("/api/inventory/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", kind, productIds, warehouse: activeLocation?.name || "" }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Could not start the audit");
      setAudit(json.data);
      setScanPlace("display");
      setDraft({});
      setSearch("");
      setAbrand("all");
      setAcat("all");
      setLimit(PAGE_SIZE);
      setView(json.data.items.some((i: any) => !i.counted) ? "pending" : "all");
      setOpen(true);
      queryClient.invalidateQueries({ queryKey: ["auditPending"] });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  // Others auditing at the same time: their counts are pulled in the moment one is saved (live-update
  // socket), keeping whatever this user is still typing.
  const auditLive = !!open && !!audit?._id && audit?.status === "In Progress";
  useLive(
    ["/api/inventory/audit"],
    async () => {
      if (!audit?._id) return;
      const json = await (await fetch(`/api/inventory/audit?id=${audit._id}`)).json().catch(() => null);
      if (!json?.success) return;
      setAudit((cur: any) => {
        if (!cur) return cur;
        const dirty = draftRef.current;
        return { ...json.data, items: json.data.items.map((i: any) => (dirty[i.productId] ? cur.items.find((c: any) => c.productId === i.productId) || i : i)) };
      });
    },
    auditLive
  );

  // Save one product: its count at every place (a blank box is 0) and the note. The physical count is their sum.
  const saveCount = async (pid: string) => {
    const item = audit.items.find((i: any) => i.productId === pid);
    const d = draftRef.current[pid];
    if (!item || !d) return;
    const saved = item.locations || {};
    let locations: Record<string, number> = {};
    for (const { key } of places) {
      const typed = d.loc?.[key];
      const v = typed !== undefined ? typed : saved[key] !== undefined ? String(saved[key]) : "";
      const n = v === "" ? 0 : Number(v);
      if (!Number.isInteger(n) || n < 0) {
        toast.error("Enter a whole number, 0 or more.");
        return;
      }
      locations[key] = n;
    }
    if (scanMode) locations = scanLocations(item.scans, locations.notBilled, audit.kind);
    const physical = Object.values(locations).reduce((t, n) => t + n, 0);
    const note = d.note !== undefined ? d.note : item.remarks || "";
    const same =
      item.counted && item.physicalStock === physical && (item.remarks || "") === note &&
      places.every(({ key }) => (Number(saved[key]) || 0) === locations[key]);
    if (same) {
      setDraft((x) => { const n = { ...x }; delete n[pid]; return n; });
      return;
    }
    try {
      const res = await fetch("/api/inventory/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "count", auditId: audit._id, counts: [{ productId: pid, locations, remarks: note, condition: item.condition || "Good" }] }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Could not save the count");
      setAudit((cur: any) => ({
        ...cur,
        items: cur.items.map((i: any) =>
          i.productId === pid ? { ...i, locations, physicalStock: physical, difference: physical - i.expectedStock, remarks: note, counted: true, countedBy: "You" } : i
        ),
      }));
      setDraft((x) => { const n = { ...x }; delete n[pid]; return n; });
      queryClient.invalidateQueries({ queryKey: ["auditPending"] });
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const finalize = async () => {
    // Scanning audit: products not scanned are closed as 0 (missing); ask first.
    if (scanMode && counted < total && !(await appConfirm(`${total - counted} product(s) are not scanned. They will be counted as 0 (missing). Finish the audit?`))) return;
    setBusy(true);
    try {
      const res = await fetch("/api/inventory/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "finalize", auditId: audit._id }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Could not finalise");
      toast.success("Daily audit finalised & recorded");
      const finishedId = audit?._id;
      setOpen(false);
      setAudit(null);
      queryClient.invalidateQueries({ queryKey: ["audits"] });
      queryClient.invalidateQueries({ queryKey: ["auditPending"] });
      // Once the audit is finished, show every product with system / physical / difference.
      if (finishedId) openDetail(finishedId);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  // Products with no stock in the system (sold out) are not shown while counting (owner, 2026-11-21); they appear as
  // "Sold" in the finished report. One found anyway (scanned / counted above 0) is shown.
  const liveItems: any[] = useMemo(
    () => (audit?.items || []).filter((i: any) => (Number(i.expectedStock) || 0) > 0 || (Number(i.physicalStock) || 0) > 0 || (i.scans || []).length > 0),
    [audit]
  );
  const counted = liveItems.filter((i: any) => i.counted).length;
  const total = liveItems.length;
  const mismatches = liveItems.filter((i: any) => i.counted && i.difference !== 0).length;

  const rows = useMemo(() => {
    if (!audit) return [];
    const q = search.trim().toLowerCase();
    return liveItems.filter((i: any) => {
      if (view === "pending" && i.counted) return false;
      if (view === "mismatch" && !(i.counted && i.difference !== 0)) return false;
      if (abrand !== "all" && (String(i.brand || "").trim().toLowerCase() || "unbranded") !== abrand) return false;
      if (acat !== "all" && String(i.category || "General").toLowerCase() !== acat) return false;
      return !q || `${i.productName} ${i.vpCode} ${i.category} ${i.brand || ""}`.toLowerCase().includes(q);
    }).sort(byBrandCat);
  }, [audit, liveItems, search, view, abrand, acat]);
  // System stock of each brand and of each brand's category (the bold rows of the paper report).
  const groupTotals = useMemo(() => {
    const brand = new Map<string, number>();
    const cat = new Map<string, number>();
    for (const i of liveItems) {
      brand.set(brandOf(i), (brand.get(brandOf(i)) || 0) + (Number(i.expectedStock) || 0));
      const k = `${brandOf(i)}|${catOf(i)}`;
      cat.set(k, (cat.get(k) || 0) + (Number(i.expectedStock) || 0));
    }
    return { brand, cat };
  }, [liveItems]);

  // Brand and category chips with how many of their products are counted.
  const brandChips = useMemo(() => {
    const m = new Map<string, { key: string; name: string; total: number; counted: number }>();
    for (const i of liveItems) {
      const name = String(i.brand || "").trim();
      const key = name.toLowerCase() || "unbranded";
      const e = m.get(key) || { key, name: name || "Unbranded", total: 0, counted: 0 };
      e.total++;
      if (i.counted) e.counted++;
      m.set(key, e);
    }
    return Array.from(m.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [liveItems]);
  const catChips = useMemo(() => {
    const m = new Map<string, { key: string; name: string; total: number; counted: number }>();
    for (const i of liveItems) {
      if (abrand !== "all" && (String(i.brand || "").trim().toLowerCase() || "unbranded") !== abrand) continue;
      const name = String(i.category || "General");
      const e = m.get(name.toLowerCase()) || { key: name.toLowerCase(), name, total: 0, counted: 0 };
      e.total++;
      if (i.counted) e.counted++;
      m.set(name.toLowerCase(), e);
    }
    return Array.from(m.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [liveItems, abrand]);

  // ── Past audit details ──────────────────────────────────────────────────
  const [detail, setDetail] = useState<any | null>(null);
  // A finished audit's product whose scanned codes are open (to change a scan's model).
  const [detailCodesOf, setDetailCodesOf] = useState<string | null>(null);
  // Click a product (while counting, or in a finished audit) to see its whole history.
  const [historyOf, setHistoryOf] = useState<{ id: string; vpCode?: string; name: string } | null>(null);
  // The audit report for the shop's WhatsApp group (owner, 2026-11-21): the summary + the report link, sent from WhatsApp.
  const [sendingReport, setSendingReport] = useState(false);
  const sendReport = async (id: string) => {
    setSendingReport(true);
    try {
      const json = await (await fetch(`/api/inventory/audit?report=${id}`)).json();
      if (!json.success) throw new Error(json.error || "Could not make the report");
      const text = auditReportMessage(json.data);
      const nav: any = navigator;
      if (nav.share) await nav.share({ text }).catch((e: any) => { if (e?.name !== "AbortError") throw e; });
      else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    } catch (e: any) {
      toast.error(e.message || "Could not open WhatsApp.");
    } finally {
      setSendingReport(false);
    }
  };
  const openDetail = async (id: string) => {
    const json = await (await fetch(`/api/inventory/audit?id=${id}`)).json();
    if (json.success) setDetail(json.data);
  };

  // "/inventory/audit?report=today" (the dashboard card, after the audit) opens today's full product report;
  // "?report=mobile" the Mobile audit's; "?start=mobile" starts (or continues) the Mobile audit.
  const reportOpened = useRef(false);
  useEffect(() => {
    if (reportOpened.current || !state) return;
    const params = new URLSearchParams(window.location.search);
    const report = params.get("report");
    if (report === "today" && today?._id && today.status !== "In Progress") {
      reportOpened.current = true;
      openDetail(String(today._id));
    } else if (report === "mobile" && todayMobile?._id && todayMobile.status !== "In Progress") {
      reportOpened.current = true;
      openDetail(String(todayMobile._id));
    } else if (report === "electronic" && todayElectronic?._id && todayElectronic.status !== "In Progress") {
      reportOpened.current = true;
      openDetail(String(todayElectronic._id));
    } else if (params.get("start") === "electronic" && canAudit) {
      reportOpened.current = true;
      startAudit("electronic");
    } else if (params.get("start") === "all" && canAudit) {
      reportOpened.current = true;
      startAudit("all");
    } else if (params.get("start") === "mobile" && canAudit) {
      reportOpened.current = true;
      startAudit("mobile");
    } else {
      return;
    }
    window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, today?._id, today?.status, todayMobile?._id, todayMobile?.status, todayElectronic?._id, todayElectronic?.status, canAudit]);

  // ── Admin: who can audit ────────────────────────────────────────────────
  const [accessOpen, setAccessOpen] = useState(false);
  const { data: people = [], refetch: refetchPeople } = useQuery({
    queryKey: ["auditAccess"],
    queryFn: async () => {
      const json = await (await fetch("/api/inventory/audit?access=1")).json();
      return json.success ? json.data : [];
    },
    enabled: isAdmin && accessOpen,
  });
  const setAccess = async (userId: string, allowed: boolean) => {
    const json = await (await fetch("/api/inventory/audit", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, allowed }),
    })).json();
    if (!json.success) return toast.error(json.error || "Could not change access");
    toast.success(allowed ? `${json.data.name} can now run the Live Audit` : `${json.data.name}'s Live Audit access removed`);
    refetchPeople();
  };

  if (state && !canAudit && !isAdmin) {
    return (
      <PageShell title="Live Audit" description="Daily physical stock audit.">
        <div className="bg-white p-8 rounded-xl border text-center text-sm text-slate-600">You do not have access to the Live Audit. Ask the Admin to enable it for you.</div>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="Live Audit — Daily Stock Audit"
      description="Count every product physically, once a day. Each count is saved the moment it is entered, with who counted it, so the Admin can watch it live."
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <div className="flex items-center gap-3">
            <Radio className={today?.status === "In Progress" ? "w-5 h-5 text-amber-600 animate-pulse" : "w-5 h-5 text-slate-400"} />
            <div className="text-xs">
              <p className="font-black text-slate-900 uppercase tracking-wide">Today&apos;s audit</p>
              <p className="text-slate-600">
                {[["Electronic", todayElectronic], ["Mobile", todayMobile], ...(today ? [["All products", today]] : [])].map(([label, a]: any) => (
                  <span key={label} className="block">
                    <b>{label}:</b>{" "}
                    {!a
                      ? "not started yet."
                      : a.status === "In Progress"
                        ? `in progress — ${a.counted}/${a.total} counted · started by ${a.auditor}`
                        : `${a.status} — finished by ${a.completedBy || a.auditor}${a.completionTime ? ` at ${a.completionTime}` : ""}`}
                  </span>
                ))}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {today && today.status !== "In Progress" && (
              <Button variant="outline" onClick={() => openDetail(String(today._id))} className="text-xs font-bold">
                <ClipboardCheck className="w-3.5 h-3.5 mr-1.5" /> Full product report
              </Button>
            )}
            {isAdmin && (
              <Button variant="outline" onClick={() => setAccessOpen(true)} className="text-xs font-bold">
                <ShieldCheck className="w-3.5 h-3.5 mr-1.5" /> Who can audit
              </Button>
            )}
            <ExportMenu
              title="Live Audit history"
              subtitle={`${audits.length} audit records`}
              data={audits.map((a: any) => ({
                "Audit Date": a.auditDate,
                Type: KIND_LABEL[a.kind] || "All products",
                Auditor: a.auditor,
                "Finished By": a.completedBy || "",
                Location: a.warehouse || "",
                "Expected Stock": a.totalExpected,
                "Physical Count": a.totalPhysical,
                "Discrepancy (Units)": a.totalDiscrepancy,
                Status: a.status,
                "Completion Time": a.completionTime || "",
              }))}
              filename="live-audits"
            />
            {todayMobile && todayMobile.status !== "In Progress" && (
              <Button variant="outline" onClick={() => openDetail(String(todayMobile._id))} className="text-xs font-bold">
                <Smartphone className="w-3.5 h-3.5 mr-1.5" /> Mobile report
              </Button>
            )}
            {canAudit && (!todayMobile || todayMobile.status === "In Progress") && (
              <Button variant="outline" onClick={() => startAudit("mobile")} disabled={busy} className="text-xs font-bold border-[#3F63AD] text-[#3F63AD]">
                <Smartphone className="w-3.5 h-3.5 mr-1.5" />
                {todayMobile ? `Continue Mobile Audit (${todayMobile.counted}/${todayMobile.total})` : "Start Mobile Audit"}
              </Button>
            )}
            {todayElectronic && todayElectronic.status !== "In Progress" && (
              <Button variant="outline" onClick={() => openDetail(String(todayElectronic._id))} className="text-xs font-bold">
                <Tv className="w-3.5 h-3.5 mr-1.5" /> Electronic report
              </Button>
            )}
            {canAudit && (!todayElectronic || todayElectronic.status === "In Progress") && (
              <Button onClick={() => startAudit("electronic")} disabled={busy} className="bg-[#3F63AD] hover:bg-[#2E4F95] text-white text-xs font-bold shadow-sm">
                <Tv className="w-3.5 h-3.5 mr-1.5" /> {todayElectronic ? `Continue Electronic Audit (${todayElectronic.counted}/${todayElectronic.total})` : "Start Electronic Audit"}
              </Button>
            )}
            {/* An older-style full audit already started today can still be finished. */}
            {canAudit && today?.status === "In Progress" && (
              <Button variant="outline" onClick={() => startAudit("all")} disabled={busy} className="text-xs font-bold">
                <ClipboardCheck className="w-3.5 h-3.5 mr-1.5" /> Continue All-products Audit
              </Button>
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b text-slate-700 uppercase font-bold">
                <tr>
                  <th className="p-3">Audit Date</th>
                  <th className="p-3">Auditor</th>
                  <th className="p-3 text-right">Counted</th>
                  <th className="p-3 text-right">Expected</th>
                  <th className="p-3 text-right">Physical</th>
                  <th className="p-3 text-right">Discrepancy</th>
                  <th className="p-3 text-center">Status</th>
                  <th className="p-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading ? (
                  <tr><td colSpan={8} className="p-6 text-center text-slate-500">Loading audit history...</td></tr>
                ) : audits.length === 0 ? (
                  <tr><td colSpan={8} className="p-6 text-center text-slate-500">No audits yet.</td></tr>
                ) : (
                  audits.map((a: any) => (
                    <tr key={a._id} onClick={() => openDetail(a._id)} className="hover:bg-slate-50 cursor-pointer" title="Click to see every product">
                      <td className="p-3 font-mono font-bold text-slate-900">{a.auditDate}{a.kind === "mobile" && <Badge className="ml-2 bg-indigo-100 text-indigo-800 text-[10px]">Mobile</Badge>}{a.kind === "electronic" && <Badge className="ml-2 bg-sky-100 text-sky-800 text-[10px]">Electronic</Badge>}</td>
                      <td className="p-3 font-semibold text-slate-700">{a.auditor}{a.completedBy && a.completedBy !== a.auditor ? ` → ${a.completedBy}` : ""}</td>
                      <td className="p-3 text-right font-mono">{a.status === "In Progress" || (a.counted > 0 && a.counted < a.total) ? `${a.counted}/${a.total}` : a.total ? `${a.total}` : "—"}</td>
                      <td className="p-3 text-right font-mono font-bold">{a.totalExpected}</td>
                      <td className="p-3 text-right font-mono font-bold text-slate-900">{a.totalPhysical}</td>
                      <td className="p-3 text-right font-mono font-bold">
                        {a.totalDiscrepancy === 0 ? <span className="text-emerald-600">0</span> : <span className="text-red-600 font-black">{a.totalDiscrepancy > 0 ? `+${a.totalDiscrepancy}` : a.totalDiscrepancy}</span>}
                      </td>
                      <td className="p-3 text-center">
                        <Badge className={a.status === "Completed" ? "bg-emerald-100 text-emerald-800" : a.status === "In Progress" ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}>{a.status}</Badge>
                      </td>
                      <td className="p-3 text-right font-mono text-slate-500">{a.completionTime || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* LIVE AUDIT WORKSPACE */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto p-5 rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#3F63AD]" /> {audit?.kind === "mobile" ? "Mobile Audit" : audit?.kind === "electronic" ? "Electronic Audit" : "Live Audit"} — {audit?.auditDate}
            </DialogTitle>
          </DialogHeader>
          {audit && (
            <div className="space-y-3 text-xs">
              <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-200">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-bold text-slate-900">{counted} of {total} products counted</span>
                  <span className="text-slate-500">{mismatches} mismatch{mismatches === 1 ? "" : "es"} · saved automatically</span>
                </div>
                <div className="h-2 rounded-full bg-white border overflow-hidden">
                  <div className="h-full bg-[#76C043] transition-all" style={{ width: `${total ? (counted / total) * 100 : 0}%` }} />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE_SIZE); }} placeholder="Search product, VP code or category..." className="pl-8 h-8 text-xs" />
                </div>
                {(["pending", "mismatch", "all"] as const).map((v) => (
                  <Button key={v} size="sm" variant={view === v ? "default" : "outline"} onClick={() => { setView(v); setLimit(PAGE_SIZE); }} className="h-8 text-xs capitalize">
                    {v === "pending" ? `Not counted (${total - counted})` : v === "mismatch" ? `Mismatch (${mismatches})` : "All"}
                  </Button>
                ))}
              </div>

              {/* Brand -> category: open a brand, then a category, to count just those products */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-black uppercase text-slate-500 w-14">Brand</span>
                  <button type="button" onClick={() => { setAbrand("all"); setAcat("all"); setLimit(PAGE_SIZE); }} className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${abrand === "all" ? "bg-[#3F63AD] border-[#3F63AD] text-white" : "bg-white border-slate-300 text-slate-600"}`}>All ({total})</button>
                  {brandChips.map((b) => (
                    <button key={b.key} type="button" onClick={() => { setAbrand(b.key); setAcat("all"); setLimit(PAGE_SIZE); }} className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${abrand === b.key ? "bg-[#3F63AD] border-[#3F63AD] text-white" : b.counted === b.total ? "bg-emerald-50 border-emerald-300 text-emerald-800" : "bg-white border-slate-300 text-slate-600"}`}>
                      {b.name} ({b.counted}/{b.total})
                    </button>
                  ))}
                </div>
                {abrand !== "all" && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-black uppercase text-slate-500 w-14">Category</span>
                    <button type="button" onClick={() => { setAcat("all"); setLimit(PAGE_SIZE); }} className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${acat === "all" ? "bg-slate-800 border-slate-800 text-white" : "bg-white border-slate-300 text-slate-600"}`}>All</button>
                    {catChips.map((c) => (
                      <button key={c.key} type="button" onClick={() => { setAcat(c.key); setLimit(PAGE_SIZE); }} className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${acat === c.key ? "bg-slate-800 border-slate-800 text-white" : c.counted === c.total ? "bg-emerald-50 border-emerald-300 text-emerald-800" : "bg-white border-slate-300 text-slate-600"}`}>
                        {c.name} ({c.counted}/{c.total})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {scanMode ? (
                <div className="space-y-1.5 rounded-xl border border-sky-200 bg-sky-50/60 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-black text-slate-800">Scanning at:</span>
                    {scanPlacesFor(audit.kind).map((pl) => (
                      <button
                        key={pl}
                        type="button"
                        onClick={() => setScanPlace(pl)}
                        className={`rounded-full border px-3 py-1 text-[11px] font-bold ${scanPlace === pl ? "border-[#3F63AD] bg-[#3F63AD] text-white" : "border-slate-300 bg-white text-slate-600"}`}
                      >
                        {places.find((l) => l.key === pl)?.label || pl}
                      </button>
                    ))}
                    <label className="ml-auto flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                      <input type="checkbox" checked={continuous} onChange={(e) => setContinuous(e.target.checked)} />
                      Scan continuously
                    </label>
                    <Button size="sm" disabled={audit.status !== "In Progress"} onClick={() => setScannerOpen(true)} className="h-8 bg-sky-600 text-xs font-bold text-white hover:bg-sky-700">
                      📦 Scan
                    </Button>
                    {audit.kind === "mobile" && (
                      <Button size="sm" variant="outline" disabled={audit.status !== "In Progress"} onClick={typeImei} className="h-8 text-xs font-bold">
                        ⌨️ Type IMEI
                      </Button>
                    )}
                  </div>
                  {lastScan && <p className={`text-[11px] font-bold ${lastScan.ok ? "text-emerald-700" : "text-rose-700"}`}>{lastScan.text}</p>}
                  {lastScan?.move && audit.status === "In Progress" && (
                    <Button size="sm" variant="outline" onClick={() => openMove(lastScan.move!.code, lastScan.move!.fromPid)} className="h-7 border-amber-300 bg-amber-50 text-[11px] font-bold text-amber-800">
                      🔁 Wrong model? Change
                    </Button>
                  )}
                  <p className="text-[11px] text-slate-500">
                    {audit.kind === "mobile" ? "Scan every phone once (its IMEI) where it is: Display or Drawer. The count comes only from the scans." : "Scan every piece once: its serial number barcode. The count at each place comes only from the scans. Not Billed (sold, bill not made yet) is typed."}
                  </p>
                </div>
              ) : (
              <p className="text-[11px] text-slate-500">
                Type how many pieces are at each place (a blank box is 0); the total is compared with the system stock. Not Billed = sold but the bill is not made yet.
              </p>
              )}
              <div className="border rounded-xl overflow-auto max-h-[48vh]">
                <table className="w-full min-w-[860px] text-xs text-left">
                  <thead className="bg-slate-100 border-b text-slate-700 uppercase font-bold sticky top-0 z-10">
                    <tr>
                      <th className="p-2">Description</th>
                      <th className="p-2 text-center w-14">Qty</th>
                      {places.map((l) => (
                        <th key={l.key} className="p-2 text-center w-20">{l.label}</th>
                      ))}
                      <th className="p-2 text-center w-14">Total</th>
                      <th className="p-2 text-center w-14">Diff</th>
                      <th className="p-2 w-36">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.length === 0 && (
                      <tr><td colSpan={places.length + 5} className="p-6 text-center text-slate-500">{view === "pending" ? "Everything is counted." : "Nothing to show."}</td></tr>
                    )}
                    {rows.slice(0, limit).map((i: any, idx: number, shownRows: any[]) => {
                      const d = draft[i.productId];
                      const saved = i.locations || {};
                      const valueAt = (key: string) => d?.loc?.[key] ?? (saved[key] ? String(saved[key]) : "");
                      const typedTotal = places.reduce((t, { key }) => t + (Number(valueAt(key)) || 0), 0);
                      const total = d ? typedTotal : i.counted ? i.physicalStock : null;
                      const diff = d ? typedTotal - i.expectedStock : i.counted ? i.difference : null;
                      const prev = shownRows[idx - 1];
                      const newBrand = !prev || brandOf(prev) !== brandOf(i);
                      const newCat = newBrand || catOf(prev) !== catOf(i);
                      const leave = (e: React.FocusEvent<HTMLTableRowElement>) => {
                        // Saved when the cursor leaves the product's row (so moving between its boxes does not save each one).
                        if (d && !e.currentTarget.contains(e.relatedTarget as Node)) saveCount(i.productId);
                      };
                      return (
                        <React.Fragment key={i.productId}>
                          {newBrand && (
                            <tr className="bg-slate-200/70 font-black text-slate-900">
                              <td className="p-2 uppercase">{brandOf(i)}</td>
                              <td className="p-2 text-center font-mono">{groupTotals.brand.get(brandOf(i)) || 0}</td>
                              <td colSpan={places.length + 3} />
                            </tr>
                          )}
                          {newCat && (
                            <tr className="bg-slate-50 font-bold text-slate-700">
                              <td className="p-2 pl-4">{catOf(i)}</td>
                              <td className="p-2 text-center font-mono">{groupTotals.cat.get(`${brandOf(i)}|${catOf(i)}`) || 0}</td>
                              <td colSpan={places.length + 3} />
                            </tr>
                          )}
                          <tr className={diff ? "bg-red-50/40" : i.counted ? "bg-emerald-50/30" : ""} onBlur={leave}>
                            <td className="p-2">
                              <p className="font-bold text-slate-900 flex items-center gap-1">
                                {i.counted && <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />}{" "}
                                <button type="button" onClick={() => setHistoryOf({ id: i.productId, vpCode: i.vpCode, name: i.productName })} className="text-left underline decoration-dotted decoration-slate-300 hover:text-[#3F63AD]" title="See this product's full history">
                                  {i.productName}
                                </button>
                              </p>
                              <span className="font-mono text-[10px] text-blue-600">VP: {i.vpCode}</span>
                              {i.counted && i.countedBy && <span className="text-[10px] text-slate-400"> · {i.countedBy}</span>}
                              {scanMode && (i.scans || []).length > 0 && (
                                <button type="button" onClick={() => setCodesOf(codesOf === i.productId ? null : i.productId)} className="ml-1 text-[10px] font-bold text-sky-700 underline">
                                  {(i.scans || []).length} scanned
                                </button>
                              )}
                              {scanMode && audit.status === "In Progress" && (i.scans || []).length > (Number(i.expectedStock) || 0) && codesOf !== i.productId && (
                                <button type="button" onClick={() => setCodesOf(i.productId)} className="ml-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  🔁 Wrong model?
                                </button>
                              )}
                              {scanMode && codesOf === i.productId && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {(i.scans || []).map((sc: any) => (
                                    <span key={sc.code} className="inline-flex items-center gap-1 rounded border border-sky-200 bg-white px-1.5 py-0.5 font-mono text-[10px]">
                                      {sc.manual ? "⌨️ " : "📦 "}{sc.code} · {places.find((l) => l.key === sc.place)?.label || sc.place}{sc.by ? ` · ${sc.by}` : ""}
                                      {audit.status === "In Progress" && (
                                        <>
                                          <button type="button" title="This piece is a different model" onClick={() => openMove(sc.code, i.productId)} className="font-bold text-amber-700">🔁 Change model</button>
                                          <button type="button" title="Remove this scan" onClick={() => removeScan(i.productId, sc.code)} className="font-bold text-rose-600">×</button>
                                        </>
                                      )}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="p-2 text-center font-mono font-bold text-slate-700">{i.expectedStock}</td>
                            {places.map(({ key }) =>
                              scanMode && key !== "notBilled" ? (
                                <td key={key} className="p-1 text-center font-mono font-bold text-slate-800">{Number(saved[key]) || <span className="text-slate-300">0</span>}</td>
                              ) : (
                              <td key={key} className="p-1 text-center">
                                <Input
                                  type="number"
                                  min="0"
                                  inputMode="numeric"
                                  disabled={audit.status !== "In Progress"}
                                  value={valueAt(key)}
                                  onChange={(e) => setDraft((x) => ({ ...x, [i.productId]: { ...x[i.productId], loc: { ...x[i.productId]?.loc, [key]: e.target.value } } }))}
                                  onKeyDown={(e) => e.key === "Enter" && saveCount(i.productId)}
                                  className="h-7 w-16 mx-auto text-center font-bold bg-white border-slate-300 px-1"
                                />
                              </td>
                              )
                            )}
                            <td className="p-2 text-center font-mono font-black text-slate-900">{total === null ? <span className="text-slate-300">—</span> : total}</td>
                            <td className="p-2 text-center font-mono font-bold">
                              {diff === null ? <span className="text-slate-300">—</span> : diff === 0 ? <span className="text-emerald-700">0</span> : <span className="text-red-600">{diff > 0 ? `+${diff}` : diff}</span>}
                            </td>
                            <td className="p-1">
                              <Input
                                disabled={audit.status !== "In Progress"}
                                value={d?.note ?? i.remarks ?? ""}
                                placeholder="e.g. bill not done"
                                onChange={(e) => setDraft((x) => ({ ...x, [i.productId]: { ...x[i.productId], note: e.target.value } }))}
                                onKeyDown={(e) => e.key === "Enter" && saveCount(i.productId)}
                                className="h-7 text-[11px] bg-white border-slate-300"
                              />
                            </td>
                          </tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
                {rows.length > limit && (
                  <div className="p-2 text-center border-t">
                    <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE_SIZE)} className="text-xs">Show more ({rows.length - limit} left)</Button>
                  </div>
                )}
              </div>
            </div>
          )}
          {scanMode && audit && (
            <>
              <BarcodeScanner
                open={scannerOpen}
                onClose={() => setScannerOpen(false)}
                onScan={(code) => { setScannerOpen(false); void sendScan(code); }}
                title={audit.kind === "mobile" ? "Scan the phone's IMEI barcode" : "Scan a piece's serial number / IMEI"}
                onTypeInstead={audit.kind === "mobile" ? typeImei : undefined}
                // The box's company barcode (EAN / UPC, only digits, 8 or 12-14 long) is the same on every piece of a model,
                // so it cannot count pieces: it is skipped and the scanner keeps looking for the serial number / IMEI.
                // Mobile audit: only the IMEI is taken; every other barcode on the box is skipped.
                accept={(code) =>
                  audit.kind === "mobile"
                    ? imeiOf(code)
                      ? true
                      : "That is not the IMEI. Scan the IMEI barcode (IMEI1: 86…), or type the IMEI."
                    : /^(\d{8}|\d{12,14})$/.test(code.trim())
                    ? `${code} is the company barcode of the box. Scan the serial number (S/N) or IMEI sticker.`
                    : true
                }
              />
              <Dialog open={!!pickFor} onOpenChange={(o) => !o && setPickFor(null)}>
                <DialogContent className="max-w-md">
                  <DialogHeader>
                    <DialogTitle className="text-sm font-bold">Which product is {pickFor}?</DialogTitle>
                  </DialogHeader>
                  <p className="text-[11px] text-slate-500">This code is not saved yet. Pick the product: it is counted and the code is saved for next time.</p>
                  <Input autoFocus value={pickSearch} onChange={(e) => setPickSearch(e.target.value)} placeholder="Search product, VP code or brand..." className="h-8 text-xs" />
                  <div className="max-h-72 overflow-y-auto divide-y rounded-lg border">
                    {audit.items
                      .filter((i: any) => {
                        const q = pickSearch.trim().toLowerCase();
                        return !q || `${i.productName} ${i.vpCode} ${i.brand || ""} ${i.category || ""}`.toLowerCase().includes(q);
                      })
                      .slice(0, 40)
                      .map((i: any) => (
                        <button
                          key={i.productId}
                          type="button"
                          onClick={() => {
                            const code = pickFor;
                            setPickFor(null);
                            if (code) void sendScan(code, i.productId, pickManual.current);
                          }}
                          className="block w-full px-3 py-2 text-left text-xs hover:bg-sky-50"
                        >
                          <span className="font-bold text-slate-800">{i.productName}</span>
                          <span className="block text-[10px] text-slate-500">{i.brand || ""} · VP {i.vpCode} · system {i.expectedStock}</span>
                        </button>
                      ))}
                  </div>
                </DialogContent>
              </Dialog>
            </>
          )}
          <DialogFooter className="mt-3">
            <Button variant="ghost" onClick={() => setOpen(false)}>Close (progress is saved)</Button>
            <Button onClick={finalize} disabled={busy || !audit || (!scanMode && counted < total) || audit?.status !== "In Progress"} className="bg-[#3F63AD] text-white font-bold" title={!scanMode && counted < total ? "Count every product first" : ""}>
              Finish audit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* PAST AUDIT DETAIL */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-6xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{KIND_LABEL[detail?.kind] || "All products"} audit {detail?.auditDate} — {detail?.status}</DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-2 text-xs">
              <p className="text-slate-600">Started by {detail.auditor}{detail.completedBy ? `, finished by ${detail.completedBy}` : ""}. {detail.items.filter((i: any) => i.difference !== 0).length} product(s) with a difference.</p>
              <ExportMenu
                title={`Audit ${detail.auditDate}`}
                subtitle={`${detail.items.length} products`}
                data={[...detail.items].sort(byBrandCat).map((i: any) => ({
                  Brand: brandOf(i),
                  Category: catOf(i),
                  Description: i.productName,
                  "VP Code": i.vpCode,
                  Qty: i.expectedStock,
                  ...Object.fromEntries(detailPlaces(detail).map((l) => [l.label, i.locations?.[l.key] ?? ""])),
                  Total: isSoldLine(i) ? "Sold" : i.counted === false ? "" : i.physicalStock,
                  Difference: i.counted === false ? "" : i.difference,
                  Note: i.remarks || "",
                  "Counted By": i.countedBy || "",
                }))}
                filename={`audit-${detail.kind || "all"}-${detail.auditDate}`}
              />
              <Button size="sm" variant="outline" onClick={() => printAudit(detail)} className="h-8 text-xs font-bold">
                <Printer className="w-3.5 h-3.5 mr-1.5" /> Print (Stock Status Report)
              </Button>
              {detail.status !== "In Progress" && (
                <Button size="sm" disabled={sendingReport} onClick={() => sendReport(detail._id)} className="h-8 ml-2 bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700">
                  {sendingReport ? "Preparing..." : "💬 Send report to WhatsApp"}
                </Button>
              )}
              <div className="border rounded-lg overflow-auto">
                <table className="w-full min-w-[820px]">
                  <thead className="bg-slate-50 text-[10px] uppercase text-slate-600">
                    <tr>
                      <th className="p-2 text-left">Description</th>
                      <th className="p-2">Qty</th>
                      {detailPlaces(detail).map((l) => (
                        <th key={l.key} className="p-2">{l.label}</th>
                      ))}
                      <th className="p-2">Total</th>
                      <th className="p-2">Diff</th>
                      <th className="p-2 text-left">Note</th>
                      <th className="p-2 text-left">By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {[...detail.items].sort(byBrandCat).map((i: any, idx: number, list: any[]) => {
                      const prev = list[idx - 1];
                      const newBrand = !prev || brandOf(prev) !== brandOf(i);
                      const newCat = newBrand || catOf(prev) !== catOf(i);
                      const sumOf = (f: (x: any) => boolean) => list.filter(f).reduce((t, x) => t + (Number(x.expectedStock) || 0), 0);
                      return (
                        <React.Fragment key={i.productId}>
                          {newBrand && (
                            <tr className="bg-slate-200/70 font-black text-slate-900">
                              <td className="p-2 uppercase">{brandOf(i)}</td>
                              <td className="p-2 text-center font-mono">{sumOf((x) => brandOf(x) === brandOf(i))}</td>
                              <td colSpan={detailPlaces(detail).length + 4} />
                            </tr>
                          )}
                          {newCat && (
                            <tr className="bg-slate-50 font-bold text-slate-700">
                              <td className="p-2 pl-4">{catOf(i)}</td>
                              <td className="p-2 text-center font-mono">{sumOf((x) => brandOf(x) === brandOf(i) && catOf(x) === catOf(i))}</td>
                              <td colSpan={detailPlaces(detail).length + 4} />
                            </tr>
                          )}
                          <tr className={i.difference ? "bg-red-50/40" : ""}>
                            <td className="p-2">
                              <button type="button" onClick={() => setHistoryOf({ id: i.productId, vpCode: i.vpCode, name: i.productName })} className="text-left underline decoration-dotted decoration-slate-300 hover:text-[#3F63AD]" title="See this product's full history">
                                {i.productName}
                              </button>{" "}
                              <span className="font-mono text-[10px] text-blue-600">{i.vpCode}</span>
                              {isScanAudit(detail.kind) && (i.scans || []).length > 0 && (
                                <button type="button" onClick={() => setDetailCodesOf(detailCodesOf === i.productId ? null : i.productId)} className={`ml-1 text-[10px] font-bold ${(Number(i.difference) || 0) > 0 ? "rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-amber-800" : "text-sky-700 underline"}`}>
                                  {(Number(i.difference) || 0) > 0 ? "🔁 Wrong model?" : `${(i.scans || []).length} scanned`}
                                </button>
                              )}
                              {isScanAudit(detail.kind) && detailCodesOf === i.productId && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {(i.scans || []).map((sc: any) => (
                                    <span key={sc.code} className="inline-flex items-center gap-1 rounded border border-sky-200 bg-white px-1.5 py-0.5 font-mono text-[10px]">
                                      {sc.manual ? "⌨️ " : "📦 "}{sc.code}{sc.by ? ` · ${sc.by}` : ""}
                                      {canAudit && (
                                        <button type="button" title="This piece is a different model" onClick={() => openMove(sc.code, i.productId, detail)} className="font-bold text-amber-700">🔁 Change model</button>
                                      )}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="p-2 text-center font-mono">{i.expectedStock}</td>
                            {detailPlaces(detail).map(({ key }) => (
                              <td key={key} className="p-2 text-center font-mono">{i.locations?.[key] ? i.locations[key] : ""}</td>
                            ))}
                            <td className="p-2 text-center font-mono font-bold">{isSoldLine(i) ? <span className="font-bold text-slate-500">Sold</span> : i.counted === false ? "—" : i.physicalStock}</td>
                            <td className="p-2 text-center font-mono font-bold">{i.difference || 0}</td>
                            <td className="p-2 text-slate-600">{i.remarks || ""}</td>
                            <td className="p-2 text-slate-500">{i.countedBy || ""}</td>
                          </tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Change a scan's model: the running audit or a finished one */}
      <Dialog open={!!moveOf} onOpenChange={(o) => !o && setMoveOf(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold">Which model is {moveOf?.code}?</DialogTitle>
          </DialogHeader>
          <p className="text-[11px] text-slate-500">
            Now counted under: <b>{(moveOf?.items || []).find((i: any) => i.productId === moveOf?.fromPid)?.productName || ""}</b>. Check the box and pick the right product: the scan moves there and the code is saved under it.
          </p>
          <Input autoFocus value={moveSearch} onChange={(e) => setMoveSearch(e.target.value)} placeholder="Search product, VP code or brand..." className="h-8 text-xs" />
          <div className="max-h-72 overflow-y-auto divide-y rounded-lg border">
            {(moveOf?.items || [])
              .filter((i: any) => {
                if (i.productId === moveOf?.fromPid) return false;
                const q = moveSearch.trim().toLowerCase();
                return !q || `${i.productName} ${i.vpCode} ${i.brand || ""} ${i.category || ""}`.toLowerCase().includes(q);
              })
              .slice(0, 40)
              .map((i: any) => (
                <button key={i.productId} type="button" onClick={() => void moveScan(i.productId)} className="block w-full px-3 py-2 text-left text-xs hover:bg-amber-50">
                  <span className="font-bold text-slate-800">{i.productName}</span>
                  <span className="block text-[10px] text-slate-500">{i.brand || ""} · VP {i.vpCode} · system {i.expectedStock} · scanned {(i.scans || []).length}</span>
                </button>
              ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* A product's whole history: when it came in, how many, and every sale with its invoice */}
      <ProductLedgerModal isOpen={!!historyOf} onClose={() => setHistoryOf(null)} productIdentifier={historyOf} />

      {/* ADMIN: WHO CAN AUDIT */}
      <Dialog open={accessOpen} onOpenChange={setAccessOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Who can run the Live Audit</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-600">Admin, Store Manager and Cashier always can. Switch it on for any other employee below.</p>
          <div className="divide-y border rounded-lg">
            {people.map((p: any) => (
              <div key={p._id} className="flex items-center justify-between p-2.5 text-xs">
                <div>
                  <p className="font-bold text-slate-900">{p.name}</p>
                  <p className="text-slate-500 capitalize">{p.designation || p.role}</p>
                </div>
                {p.byRole ? (
                  <Badge className="bg-slate-100 text-slate-700">By role</Badge>
                ) : (
                  <Button size="sm" variant={p.granted ? "default" : "outline"} onClick={() => setAccess(p._id, !p.granted)} className="h-7 text-xs">
                    {p.granted ? "Allowed — remove" : "Allow"}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
