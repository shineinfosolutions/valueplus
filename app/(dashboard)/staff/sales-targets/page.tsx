"use client";

import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { PageShell } from "@/components/shared/page-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/utils";
import { TargetCard } from "@/components/staff/SalesTargetCard";
import { todayInIndia } from "@/lib/today";

/** Admin, Manager and HR give targets and see everyone's; a salesman sees his own. */
const MANAGER_ROLES = ["admin", "superadmin", "manager", "hr"];

export default function SalesTargetsPage() {
  const { data: session } = useSession();
  const role = String((session?.user as any)?.role || "").toLowerCase();
  const isManager = MANAGER_ROLES.includes(role);
  const queryClient = useQueryClient();
  const [staff, setStaff] = useState("all");

  const { data, isLoading } = useQuery({
    queryKey: ["sales-targets", staff],
    queryFn: async () => {
      const json = await (await fetch(`/api/sales-targets${isManager && staff !== "all" ? `?staff=${encodeURIComponent(staff)}` : ""}`)).json();
      if (!json.success) throw new Error(json.error || "Could not load the targets");
      return json.data as any[];
    },
    enabled: !!role,
    meta: { live: ["/api/invoices", "/api/staff/tasks"] },
  });
  const targets = data || [];
  const people = useMemo(() => Array.from(new Set(targets.map((t) => t.assignedStaff))).sort(), [targets]);

  // ── New target (Admin / Manager / HR) ──
  const [open, setOpen] = useState(false);
  const today = todayInIndia();
  const monthEnd = (() => {
    const d = new Date(`${today.slice(0, 7)}-01T12:00:00+05:30`);
    d.setMonth(d.getMonth() + 1, 0);
    return d.toISOString().slice(0, 10);
  })();
  const blank = { taskTitle: "", assignedStaff: "", targetBrand: "", targetProduct: "", targetQty: "", targetAmount: "", assignedDate: today, dueDate: monthEnd, countFrom: `${today.slice(0, 7)}-01` };
  const [form, setForm] = useState(blank);
  const { data: users = [] } = useQuery({
    queryKey: ["users-for-targets"],
    queryFn: async () => {
      const json = await (await fetch("/api/users")).json();
      return json.success && Array.isArray(json.data) ? json.data.filter((u: any) => u.status !== "inactive") : [];
    },
    enabled: isManager && open,
  });
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!form.assignedStaff) return toast.error("Choose the salesman.");
    if (!form.targetBrand.trim() && !form.targetProduct.trim() && !(Number(form.targetAmount) > 0) && !(Number(form.targetQty) > 0)) {
      return toast.error("Set an amount, units, a brand or a product.");
    }
    setSaving(true);
    try {
      const json = await (
        await fetch("/api/staff/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            taskTitle: form.taskTitle.trim() || `Sales target ${form.targetBrand || form.targetProduct || ""}`.trim(),
            assignedStaff: form.assignedStaff,
            taskType: "sales_target",
            targetBrand: form.targetBrand.trim(),
            targetProduct: form.targetProduct.trim(),
            targetQty: Number(form.targetQty) || 0,
            targetAmount: Number(form.targetAmount) || 0,
            assignedDate: form.assignedDate,
            dueDate: form.dueDate,
            countFrom: form.countFrom,
            priority: "High",
            status: "Pending",
            description: "",
            createdBy: session?.user?.name || "",
          }),
        })
      ).json();
      if (!json.success) throw new Error(json.error || "Could not save the target");
      toast.success(`Target given to ${form.assignedStaff}.`);
      setOpen(false);
      setForm(blank);
      queryClient.invalidateQueries({ queryKey: ["sales-targets"] });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell title="Sales Targets" description="Each salesman's target: what it is, how much is achieved and how much is left, with a graph, the other products sold and the incentive.">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-3">
          {isManager ? (
            <select value={staff} onChange={(e) => setStaff(e.target.value)} className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm">
              <option value="all">All salesmen</option>
              {people.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          ) : (
            <p className="text-sm font-bold text-slate-700">Your targets</p>
          )}
          {isManager && (
            <Button onClick={() => setOpen(true)} className="bg-[#3F63AD] text-white text-xs font-bold">
              <Plus className="w-3.5 h-3.5 mr-1" /> New target
            </Button>
          )}
        </div>

        {isLoading ? (
          <p className="text-sm text-slate-500">Loading targets...</p>
        ) : targets.length === 0 ? (
          <p className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500">No sales target yet.</p>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {targets.map((t) => (
              <TargetCard key={t._id} t={t} />
            ))}
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New sales target</DialogTitle>
            <DialogDescription>Counted from the bills automatically, from the start date to the due date.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div>
              <Label>Salesman *</Label>
              <select value={form.assignedStaff} onChange={(e) => setForm({ ...form, assignedStaff: e.target.value })} className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm">
                <option value="">Choose...</option>
                {(users as any[]).map((u) => (
                  <option key={u._id} value={u.name}>{u.name}</option>
                ))}
              </select>
            </div>
            <div>
              <Label>Title</Label>
              <Input value={form.taskTitle} onChange={(e) => setForm({ ...form, taskTitle: e.target.value })} placeholder="e.g. November 2026" className="mt-1" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><Label>Brand</Label><Input value={form.targetBrand} onChange={(e) => setForm({ ...form, targetBrand: e.target.value })} placeholder="e.g. Haier" className="mt-1" /></div>
              <div><Label>Product (optional)</Label><Input value={form.targetProduct} onChange={(e) => setForm({ ...form, targetProduct: e.target.value })} placeholder="e.g. AC" className="mt-1" /></div>
              <div><Label>Target amount (₹)</Label><Input type="number" min="0" value={form.targetAmount} onChange={(e) => setForm({ ...form, targetAmount: e.target.value })} className="mt-1" /></div>
              <div><Label>Target units</Label><Input type="number" min="0" value={form.targetQty} onChange={(e) => setForm({ ...form, targetQty: e.target.value })} className="mt-1" /></div>
              <div><Label>Count from</Label><Input type="date" value={form.countFrom} onChange={(e) => setForm({ ...form, countFrom: e.target.value })} className="mt-1" /></div>
              <div><Label>Due date</Label><Input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="mt-1" /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving} className="bg-[#3F63AD] text-white">{saving ? "Saving..." : "Give target"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
