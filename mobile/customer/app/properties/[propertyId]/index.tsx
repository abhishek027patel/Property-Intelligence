import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { formatDate } from "@pi/domain/format";
import type { PropertyWorkspace } from "@pi/domain/property";
import { confidenceLabel, coverageLabel, formatInrRange, repairsText } from "@pi/domain/trust";
import { severityLabel } from "@pi/domain/inspection-sync";
import { useResource } from "@pi/mobile-kit/api";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading, SampleTag } from "@pi/mobile-kit/ui";
import type { MyProperty } from "@pi/web-auth/customer";
import { sampleMode } from "@/lib/config";
import { downloadReport, useCustomerApi } from "@/lib/customer";
import { bySeverity, hasReport, severityCounts } from "@/lib/report-core";
import { sampleProperties, samplePropertyWorkspace } from "@/lib/sample";

const SEVERITY_COLOR = { CRITICAL: color.red, HIGH: color.orange, MEDIUM: color.cyan, LOW: color.soft } as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={type.heading} accessibilityRole="header">{title}</Text>
      {children}
    </View>
  );
}

/**
 * The Property Health Report on the phone (SSOT 141.4). Trust stays three separate things: what was covered, how
 * each finding is known, and where each issue stands. Estimates are INR ranges, never quotes.
 */
export default function PropertyReport() {
  const { propertyId = "" } = useLocalSearchParams<{ propertyId: string }>();
  const { data: w, error, loading } = useResource<PropertyWorkspace>(`/v1/properties/${encodeURIComponent(propertyId)}/workspace`, samplePropertyWorkspace, true);
  const [pdf, setPdf] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const mine = useResource<MyProperty[]>("/v1/me/properties", sampleProperties, true);
  const api = useCustomerApi();
  const [payError, setPayError] = useState<string | null>(null);

  if (!w && loading) return <Loading label="Loading the report…" />;
  if (!w) return <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.md }}><Banner tone="bad">{error?.message ?? "This property could not be loaded."}</Banner></View>;
  const r = w.report;
  const property = mine.data?.find((p) => p.id === w.property.id);
  const activeJob = property?.jobs.find((j) => j.status !== "CANCELLED" && j.status !== "DELIVERED");
  const unpaid = property?.jobs.find((j) => j.payOnline && j.payment === "PENDING" && j.status !== "CANCELLED");
  const go = (pathname: "/properties/[propertyId]/book" | "/properties/[propertyId]/documents" | "/properties/[propertyId]/assistant" | "/properties/[propertyId]/passport" | "/properties/[propertyId]/quotes" | "/properties/[propertyId]/decision") =>
    router.push({ pathname, params: { propertyId: w.property.id } });
  const pay = async (jobId: string) => {
    setPayError(null);
    try {
      // The payment provider's page in the phone's browser; the app never sees card details.
      await WebBrowser.openBrowserAsync(await api.paymentLink(jobId));
      await mine.reload();
    } catch (e) {
      setPayError((e as ApiError).message);
    }
  };

  const share = () => {
    setPdf({ busy: true, error: null });
    downloadReport(w.property.id, w.property.title)
      .then(() => setPdf({ busy: false, error: null }))
      .catch((e: ApiError) => setPdf({ busy: false, error: e.message }));
  };

  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.lg }}>
      {(w.isSample || sampleMode) && <SampleTag />}
      <View style={{ gap: 4 }}>
        <Text style={type.kicker}>{w.property.type.toUpperCase()} · {w.property.id}</Text>
        <Text style={type.title} accessibilityRole="header">{w.property.title}</Text>
        <Text style={type.body}>{w.property.location}</Text>
      </View>

      {unpaid && (
        <View style={{ gap: space.sm }}>
          <Banner tone="info">Your {unpaid.product} request is waiting for payment.</Banner>
          {payError && <Banner tone="bad">{payError}</Banner>}
          <Button label="Pay online" onPress={() => void pay(unpaid.id)} />
        </View>
      )}
      {!sampleMode && property && !activeJob && !hasReport(w) && <Button label="Book an inspection" onPress={() => go("/properties/[propertyId]/book")} />}

      {!hasReport(w) ? (
        <Banner tone="info">The report appears here once the inspection is done and quality review has approved it. We will notify you.</Banner>
      ) : (
        <>
          {r.corrections?.map((c) => <Banner key={c.at} tone="info">{`Corrected ${formatDate(c.at)}: ${c.text}`}</Banner>)}
          <View style={{ borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, padding: space.md, gap: space.sm }}>
            <Text style={type.kicker}>DECISION SIGNAL</Text>
            <Text style={type.heading}>{r.decisionSignal}</Text>
            <Text style={type.body}>{r.decisionDetail}</Text>
            <Text style={type.small}>
              {confidenceLabel[r.confidence.band]}: {r.confidence.basis}
            </Text>
            <Text style={type.small}>Issued {formatDate(r.issuedAt)} · {r.reviewerLabel}</Text>
          </View>

          <Section title="Repairs: platform estimate">
            <Text style={[type.strong, { fontSize: 20 }]}>{repairsText(r.remediation)}</Text>
            <Text style={type.small}>{r.remediationNote} An estimate is not a quote, and a quote is not the actual cost.</Text>
          </Section>

          <Section title="What was covered">
            {r.systems.map((s) => (
              <View key={s.system} style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md, borderBottomWidth: 1, borderColor: color.line, paddingVertical: space.sm }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={type.strong}>{s.system}</Text>
                  <Text style={type.small}>{s.note}</Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 2 }}>
                  <Text style={[type.small, { color: s.coverage === "ASSESSED" ? color.text : color.orange }]}>{coverageLabel[s.coverage]}</Text>
                  <Text style={type.small}>{s.issueCount} issue{s.issueCount === 1 ? "" : "s"}</Text>
                </View>
              </View>
            ))}
            <Text style={type.small}>Not assessed is not passed: areas not fully assessed are shown as such.</Text>
          </Section>

          <Section title={`Findings (${r.findings.length})`}>
            {r.findings.length > 0 && <Text style={type.small}>{severityCounts(r.findings)}</Text>}
            {bySeverity(r.findings).map((f) => (
              <Pressable
                key={f.id}
                accessibilityRole="button"
                accessibilityLabel={`${severityLabel[f.severity]} severity: ${f.title}, ${f.location}`}
                onPress={() => router.push({ pathname: "/properties/[propertyId]/findings/[findingId]", params: { propertyId: w.property.id, findingId: f.id } })}
                style={({ pressed }) => ({ borderWidth: 1, borderColor: color.line, borderLeftWidth: 3, borderLeftColor: SEVERITY_COLOR[f.severity], backgroundColor: pressed ? color.raised : color.surface, padding: space.md, gap: 4 })}
              >
                <Text style={type.kicker}>{severityLabel[f.severity].toUpperCase()} · {f.system.toUpperCase()}</Text>
                <Text style={type.strong}>{f.title}</Text>
                <Text style={type.small}>{f.location}{f.estimate ? ` · estimate ${formatInrRange(f.estimate)}` : ""}</Text>
              </Pressable>
            ))}
          </Section>

          {r.actions.length > 0 && (
            <Section title="What to do next">
              {r.actions.map((a) => (
                <View key={a.order} style={{ gap: 2 }}>
                  <Text style={type.strong}>{a.order}. {a.title}</Text>
                  <Text style={type.small}>{a.timing} · {a.type}</Text>
                </View>
              ))}
            </Section>
          )}

          <Text style={type.small}>{r.basis}</Text>
          {pdf.error && <Banner tone="bad">{pdf.error}</Banner>}
          {!w.isSample && !sampleMode && <Button label="Save or share the report (PDF)" busy={pdf.busy} onPress={share} />}
        </>
      )}

      <View style={{ gap: space.sm }}>
        <Button label="Ask about this property" kind="ghost" onPress={() => go("/properties/[propertyId]/assistant")} />
        <Button label="Documents" kind="ghost" onPress={() => go("/properties/[propertyId]/documents")} />
        <Button label={`Property Passport (${w.records.passport.length})`} kind="ghost" onPress={() => go("/properties/[propertyId]/passport")} />
        {hasReport(w) && <Button label="Total cost and decision" kind="ghost" onPress={() => go("/properties/[propertyId]/decision")} />}
        {hasReport(w) && <Button label="Vendor quotes" kind="ghost" onPress={() => go("/properties/[propertyId]/quotes")} />}
      </View>
    </ScrollView>
  );
}
