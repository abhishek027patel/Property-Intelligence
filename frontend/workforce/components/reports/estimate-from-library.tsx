"use client";

import { useEffect, useState } from "react";
import { cityOf, estimateFromItem, itemsFor, type CostItem } from "@pi/domain/cost-library";
import type { DraftFinding } from "@pi/domain/report";
import { api, usingApi } from "@/lib/api/client";

/** The cost library, loaded once for the editor (empty in sample mode or when it cannot be read). */
export function useCostLibrary(): CostItem[] {
  const [items, setItems] = useState<CostItem[]>([]);
  useEffect(() => {
    if (!usingApi) return;
    let live = true;
    api<{ items: CostItem[] }>("/v1/admin/cost-library")
      .then(({ data }) => live && setItems(data.items))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, []);
  return items;
}

/**
 * Fills a finding's estimate from a cost library item and a quantity, with the basis the customer will see
 * (assumptions, exclusions, source, date, city). The author can still change the numbers; that clears the basis.
 */
export default function EstimateFromLibrary({ finding, location, library, onApply }: { finding: DraftFinding; location: string; library: CostItem[]; onApply: (patch: Partial<DraftFinding>) => void }) {
  const city = cityOf(location);
  const options = itemsFor(library, finding.system, city);
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [problem, setProblem] = useState<string | null>(null);
  if (options.length === 0) return null;

  const apply = () => {
    const item = options.find((i) => i.id === itemId);
    if (!item) return setProblem("Choose an item.");
    const result = estimateFromItem(item, Number(quantity), city);
    if ("problem" in result) return setProblem(result.problem);
    setProblem(null);
    onApply({ estimateMin: result.range.min, estimateMax: result.range.max, estimateBasis: result.basis });
  };

  const unit = options.find((i) => i.id === itemId)?.unit;
  return (
    <div className="estimate-library">
      <div className="ops-grid-3">
        <label className="ops-field"><span>From the cost library ({finding.system}{city ? `, ${city}` : ""})</span>
          <select className="ops-input" value={itemId} onChange={(e) => setItemId(e.target.value)}>
            <option value="">Choose work…</option>
            {options.map((i) => <option key={i.id} value={i.id}>{i.title} (₹{i.minPerUnit.toLocaleString("en-IN")}–{i.maxPerUnit.toLocaleString("en-IN")} / {i.unit})</option>)}
          </select>
        </label>
        <label className="ops-field"><span>Quantity{unit ? ` (${unit})` : ""}</span><input className="ops-input" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
        <button type="button" className="ops-button ops-button--small" onClick={apply}>Use estimate</button>
      </div>
      {problem && <p className="ops-message ops-message--bad" role="alert">{problem}</p>}
    </div>
  );
}
