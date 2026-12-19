import { useBatteryLevel, useLowPowerMode } from "expo-battery";
import { useNetworkState } from "expo-network";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useCall } from "@pi/mobile-kit/api";
import { sampleMode } from "./config";
import { freeSpace } from "./photos";
import { syncDraft, type SyncOutcome } from "./sync";
import { fieldWarnings } from "./warnings-core";

export type SyncState = { phase: "idle" | "syncing" | "done" | "sample"; last: SyncOutcome | null };

/** True when the phone has a connection that reaches the internet (unknown counts as online: try, then report). */
export function useOnline(): boolean {
  const net = useNetworkState();
  return net.isConnected !== false && net.isInternetReachable !== false;
}

/**
 * Syncs one job's draft: a few seconds after each change, when the app comes back to the screen, and when the
 * connection returns. Work is always saved on the phone first, so a failed sync loses nothing.
 */
export function useAutoSync(jobId: string, updatedAt: string | null) {
  const call = useCall();
  const online = useOnline();
  const [state, setState] = useState<SyncState>({ phase: sampleMode ? "sample" : "idle", last: null });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const run = useCallback(async () => {
    if (sampleMode) return;
    setState((s) => ({ ...s, phase: "syncing" }));
    const last = await syncDraft(call, jobId);
    setState({ phase: "done", last });
  }, [call, jobId]);

  useEffect(() => {
    if (sampleMode || !updatedAt || !online) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void run(), 4000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [online, run, updatedAt]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active" && online) void run();
    });
    return () => sub.remove();
  }, [online, run]);

  return { state, online, syncNow: run };
}

/** Battery and storage warnings for the field (SSOT 141.3). */
export function useFieldWarnings(): string[] {
  const level = useBatteryLevel();
  const lowPower = useLowPowerMode();
  const [free, setFree] = useState<number | null>(null);
  useEffect(() => {
    setFree(freeSpace());
    const id = setInterval(() => setFree(freeSpace()), 60_000);
    return () => clearInterval(id);
  }, []);
  return fieldWarnings({ level: level >= 0 ? level : null, lowPower }, free);
}
