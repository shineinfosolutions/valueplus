"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { Tags } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AssignBrandsDialog } from "@/components/dashboard/AssignBrandsDialog";
import { useExclusivePopup } from "@/lib/popup-queue";

/** "Later" hides the popup for this long; then it comes back while products still lack a brand. */
const LATER_MS = 30 * 60 * 1000;
const LATER_KEY = "brand-fix-later-until";

/**
 * For the Store Manager (owner, 2026-11-18): a popup that keeps coming back until every active product has its real
 * brand (no brand, "Unbranded", or a category like "STABLIZERS" in the brand: e.g. the V-Guard stabilisers). "Fix now"
 * opens the Assign brands tool (GET/POST /api/items/assign-brands), which proposes the brand from the name.
 */
export function BrandFixReminder() {
  const { data: session } = useSession();
  const role = String((session?.user as any)?.role || "").toLowerCase();
  const isManager = role === "manager";
  const queryClient = useQueryClient();
  const [now, setNow] = useState(() => Date.now());
  const [fixOpen, setFixOpen] = useState(false);
  const [hiddenUntil, setHiddenUntil] = useState(0);

  useEffect(() => {
    try {
      setHiddenUntil(Number(localStorage.getItem(LATER_KEY)) || 0);
    } catch {
      /* no storage: it simply shows */
    }
    const t = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const { data } = useQuery({
    // Its own key under "assign-brands": the dialog keeps the full answer under ["assign-brands"].
    queryKey: ["assign-brands", "reminder"],
    queryFn: async () => {
      const j = await (await fetch("/api/items/assign-brands")).json();
      return j.success ? (j.data?.items as any[]) || [] : [];
    },
    enabled: isManager,
    refetchInterval: 15 * 60 * 1000,
  });
  const missing = data || [];
  // One pop-up at a time across the app (lib/popup-queue.ts).
  const show = useExclusivePopup("brand-fix", isManager && missing.length > 0 && !fixOpen && now >= hiddenUntil);
  if (!isManager || missing.length === 0) return null;
  const examples = missing.slice(0, 3).map((i) => i.name).join(", ");

  const later = () => {
    const until = Date.now() + LATER_MS;
    setHiddenUntil(until);
    try {
      localStorage.setItem(LATER_KEY, String(until));
    } catch {
      /* ignore */
    }
  };

  return (
    <>
      <Dialog open={show} onOpenChange={(o) => !o && later()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Tags className="h-5 w-5 text-amber-600" /> {missing.length} products need their brand</DialogTitle>
            <DialogDescription>
              These products have no brand, &quot;Unbranded&quot;, or a category in place of the brand, so they do not show under their brand in
              Products and reports. For example: {examples}
              {missing.length > 3 ? " and more" : ""}. This reminder comes back until they are all fixed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={later}>Later (30 min)</Button>
            <Button onClick={() => setFixOpen(true)} className="bg-[#3F63AD] text-white">Fix now</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AssignBrandsDialog
        open={fixOpen}
        onClose={() => {
          setFixOpen(false);
          queryClient.invalidateQueries({ queryKey: ["assign-brands"] });
        }}
        onApplied={() => queryClient.invalidateQueries({ queryKey: ["assign-brands"] })}
      />
    </>
  );
}
