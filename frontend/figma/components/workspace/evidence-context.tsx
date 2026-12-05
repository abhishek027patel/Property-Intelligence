"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Finding } from "@/lib/domain/property";
import EvidenceDrawer from "./evidence-drawer";

type EvidenceDrawerApi = { openFinding: (findingId: string) => void };

const EvidenceDrawerContext = createContext<EvidenceDrawerApi | null>(null);

/** Lets any claim in the workspace open its evidence chain (SSOT 111: "How do you know this?"). */
export function EvidenceDrawerProvider({ findings, children }: { findings: Finding[]; children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const openFinding = useCallback((findingId: string) => setActiveId(findingId), []);
  const api = useMemo(() => ({ openFinding }), [openFinding]);
  const active = findings.find((finding) => finding.id === activeId) ?? null;

  return (
    <EvidenceDrawerContext.Provider value={api}>
      {children}
      {active && <EvidenceDrawer finding={active} onClose={() => setActiveId(null)} />}
    </EvidenceDrawerContext.Provider>
  );
}

export function useEvidenceDrawer(): EvidenceDrawerApi {
  const api = useContext(EvidenceDrawerContext);
  if (!api) throw new Error("useEvidenceDrawer must be used inside EvidenceDrawerProvider");
  return api;
}

/** Button that opens the evidence chain for one finding. */
export function OpenEvidenceButton({
  findingId,
  className,
  children,
}: {
  findingId: string;
  className?: string;
  children: ReactNode;
}) {
  const { openFinding } = useEvidenceDrawer();
  return (
    <button type="button" className={className} onClick={() => openFinding(findingId)}>
      {children}
    </button>
  );
}
