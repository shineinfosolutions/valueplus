"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { appPrompt } from "@/components/shared/AppDialogs";
import { subCategoriesOf } from "@/lib/sub-category";

const ADD_NEW = "__add_new_sub__";

/**
 * Optional sub-category of a product under its category (owner, 2026-11-21), e.g. Air Conditioners > Split AC.
 * Lists the chosen category's sub-categories, "None", and "+ Add new sub-category". Shown once a category is chosen.
 */
export function SubCategorySelect({
  category,
  value,
  onChange,
  className = "",
}: {
  category: string;
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const { data: all = [] } = useQuery({
    queryKey: ["categories", "all"],
    queryFn: async () => {
      const json = await (await fetch("/api/categories?all=1")).json();
      return json.success ? json.data : [];
    },
  });
  if (!String(category || "").trim()) return null;
  const subs = subCategoriesOf(all as any[], category);
  const parent = (all as any[]).find((c) => !c.parentId && String(c.name || "").trim().toLowerCase() === category.trim().toLowerCase());

  const addNew = async () => {
    if (!parent) {
      toast.error(`Add "${category}" in Masters > Categories first.`);
      return;
    }
    const name = String((await appPrompt(`New sub-category under ${category}`, "")) || "").trim();
    if (!name) return;
    const json = await (
      await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, parentId: String(parent._id || parent.id), status: "active" }),
      })
    ).json();
    if (!json.success) {
      toast.error(json.error || "Could not add the sub-category.");
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["categories"] });
    onChange(name);
    toast.success(`Sub-category "${name}" added.`);
  };

  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold text-slate-700">Sub-category <span className="font-normal text-slate-400">(optional)</span></Label>
      <select
        aria-label="Sub-category"
        value={value || ""}
        onChange={(e) => (e.target.value === ADD_NEW ? void addNew() : onChange(e.target.value))}
        className={`h-9 w-full rounded-md border border-slate-300 bg-slate-50 px-2 text-sm font-semibold text-slate-800 ${className}`}
      >
        <option value="">None</option>
        {value && !subs.includes(value) && <option value={value}>{value}</option>}
        {subs.map((s) => (
          <option key={s} value={s}>{s}</option>
        ))}
        <option value={ADD_NEW}>+ Add new sub-category</option>
      </select>
    </div>
  );
}
