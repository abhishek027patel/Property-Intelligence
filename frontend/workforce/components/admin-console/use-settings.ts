"use client";

import { useCallback, useEffect, useState } from "react";
import { settingsProblems, type PlatformSettings } from "@pi/domain/settings";
import { api, ApiError } from "@/lib/api/client";
import { usingApi } from "@/lib/api/use-api";

export type SaveMessage = { tone: "ok" | "bad"; text: string };

/**
 * The platform settings for the admin pages (SSOT 140.4 Admin), saved whole with If-Match so two admins never
 * overwrite each other silently. Every page edits its own part; the checks are the shared rules in packages/domain.
 */
export function useSettings(savedText: string) {
  const [etag, setEtag] = useState<string | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<SaveMessage | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!usingApi) return;
    api<PlatformSettings>("/v1/admin/settings")
      .then(({ data, etag: e }) => {
        setSettings(data);
        setEtag(e);
        setDirty(false);
      })
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "Could not load the settings."));
  }, [tick]);

  const update = useCallback((next: PlatformSettings) => {
    setSettings(next);
    setDirty(true);
    setMessage(null);
  }, []);

  const save = useCallback(async () => {
    if (!settings) return;
    try {
      const { products, offers, cities, announcement, features, aiPrices, policies } = settings;
      const { data, etag: e } = await api<PlatformSettings>("/v1/admin/settings", {
        method: "PUT",
        body: { products, offers, cities, announcement, features, aiPrices, policies },
        headers: etag ? { "if-match": etag } : {},
      });
      setSettings(data);
      setEtag(e);
      setDirty(false);
      setMessage({ tone: "ok", text: savedText });
    } catch (e) {
      if (e instanceof ApiError && e.status === 412) {
        setMessage({ tone: "bad", text: "Someone else changed the settings since you opened them. Their version is now shown; make your change again." });
        setTick((t) => t + 1);
        return;
      }
      setMessage({ tone: "bad", text: e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Could not save." });
    }
  }, [settings, etag, savedText]);

  return { settings, loadError, message, dirty, problems: settings ? settingsProblems(settings) : [], update, save };
}

/** A date input's value (India time) for a stored UTC time. */
export function istDate(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));
}

/** A stored UTC time for a date picked in India: the start of that day, or its last second. */
export function fromIstDate(date: string, endOfDay: boolean): string | null {
  if (!date) return null;
  return new Date(`${date}T${endOfDay ? "23:59:59" : "00:00:00"}+05:30`).toISOString();
}

/** A datetime-local input's value (India time) for a stored UTC time. */
export function istDateTime(iso: string | null): string {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

export function fromIstDateTime(value: string): string | null {
  if (!value) return null;
  return new Date(`${value}:00+05:30`).toISOString();
}

/** Whole rupees from what was typed (digits only). */
export function rupees(value: string): number {
  return Number(value.replace(/[^\d]/g, "")) || 0;
}
