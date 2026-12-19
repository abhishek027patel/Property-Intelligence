import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { comparisonRows, compareProblem, NOT_AVAILABLE } from "@pi/domain/customer-views";
import type { PropertyWorkspace } from "@pi/domain/property";
import type { MyProperty } from "@pi/web-auth/customer";
import { useCall, useResource } from "@pi/mobile-kit/api";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Loading, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { sampleProperties, samplePropertyWorkspace } from "@/lib/sample";

const MISSING = new Set([NOT_AVAILABLE, "Not provided"]);

/**
 * Compare 2–4 delivered reports (SSOT 131.15), with the same rows as the websites. Missing values are said, never
 * scored as zero. On a phone each measure is a card with one line per property.
 */
export default function Compare() {
  const call = useCall();
  const mine = useResource<MyProperty[]>("/v1/me/properties", sampleProperties, true);
  const [workspaces, setWorkspaces] = useState<PropertyWorkspace[] | null>(sampleMode ? [samplePropertyWorkspace] : null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (sampleMode || !mine.data) return;
    const delivered = mine.data.filter((p) => p.reportAvailable);
    let live = true;
    Promise.all(delivered.map((p) => call<PropertyWorkspace>(`/v1/properties/${encodeURIComponent(p.id)}/workspace`)))
      .then((ws) => live && setWorkspaces(ws))
      .catch((e: ApiError) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [call, mine.data]);

  const chosen = useMemo(() => selected.map((id) => workspaces?.find((w) => w.property.id === id)).filter((w): w is PropertyWorkspace => w !== undefined), [selected, workspaces]);
  const rows = useMemo(() => comparisonRows(chosen), [chosen]);
  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < 4 ? [...cur, id] : cur));

  if (!workspaces && !error) return <Loading label="Loading your reports…" />;
  const problem = compareProblem(chosen.length);
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }}>
      {sampleMode && <SampleTag />}
      <Text style={type.body}>Choose two to four properties with a delivered report. Only what the reports support is compared; anything missing says so.</Text>
      {error && <Banner tone="bad">{error}</Banner>}
      {(workspaces?.length ?? 0) < 2 ? (
        <Banner tone="info">Comparison needs two delivered reports. You have {workspaces?.length === 1 ? "one" : "none"} so far.</Banner>
      ) : (
        <View style={{ gap: space.sm }} accessibilityLabel="Properties to compare, up to four">
          {workspaces?.map((w) => {
            const on = selected.includes(w.property.id);
            return (
              <Pressable key={w.property.id} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !on && selected.length >= 4 }} disabled={!on && selected.length >= 4} onPress={() => toggle(w.property.id)} style={{ minHeight: 48, justifyContent: "center", borderWidth: 1, borderColor: on ? color.blue : color.line, backgroundColor: on ? color.raised : color.surface, padding: space.md }}>
                <Text style={type.strong}>{on ? "✓ " : ""}{w.property.title}</Text>
                <Text style={type.small}>{w.property.id} · {w.property.location}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {(workspaces?.length ?? 0) >= 2 && problem && <Text style={type.small}>{problem}</Text>}
      {!problem &&
        rows.map((r) => (
          <View key={r.label} style={{ borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: space.xs }}>
            <Text style={type.kicker}>{r.label.toUpperCase()}</Text>
            {r.note && <Text style={type.small}>{r.note}</Text>}
            {r.values.map((v, i) => (
              <View key={i} style={{ flexDirection: "row", gap: space.sm }}>
                <Text style={[type.small, { width: 92 }]}>{chosen[i]?.property.id}</Text>
                <Text style={[type.body, { flex: 1, color: MISSING.has(v) ? color.muted : color.text }]}>{v}</Text>
              </View>
            ))}
          </View>
        ))}
    </ScrollView>
  );
}
