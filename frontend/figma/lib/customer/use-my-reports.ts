"use client";

import { useEffect, useState } from "react";
import type { PropertyWorkspace } from "@pi/domain/property";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { useCustomer } from "./auth";
import { customerApi, errorText, type MyProperty } from "./api";

/** The signed-in customer's properties and the reports delivered for them (loaded in the browser with their token). */
export function useMyReports() {
  const { signedIn } = useCustomer();
  const [properties, setProperties] = useState<MyProperty[] | null>(null);
  const [workspaces, setWorkspaces] = useState<PropertyWorkspace[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!CUSTOMER_ACCOUNTS || !signedIn) return;
    let live = true;
    customerApi
      .myProperties()
      .then(async (list) => {
        if (!live) return;
        setProperties(list);
        const results = await Promise.allSettled(list.filter((p) => p.reportAvailable).map((p) => customerApi.workspace(p.id)));
        if (live) setWorkspaces(results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
      })
      .catch((e: unknown) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [signedIn]);
  return { signedIn, properties, workspaces, error, loading: signedIn && properties === null && error === null };
}
