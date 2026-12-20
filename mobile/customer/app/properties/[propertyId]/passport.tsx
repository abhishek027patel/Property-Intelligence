import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { formatDate } from "@pi/domain/format";
import { OWNER_ENTRY_KINDS, ownerEntryProblems, type OwnerEntryInput, type OwnerEntryKind } from "@pi/domain/passport-entries";
import type { PropertyDocument } from "@pi/domain/property";
import { recordVerificationLabel, type PropertyWorkspace } from "@pi/domain/property";
import { formatInr } from "@pi/domain/trust";
import { useResource } from "@pi/mobile-kit/api";
import { color, space, type } from "@pi/mobile-kit/theme";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { Banner, Button, Loading, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { useCustomerApi } from "@/lib/customer";
import { parseRupees, todayInIndia, toggleId } from "@/lib/entry-core";
import { Chip, Choices, Field } from "@/lib/form";
import { CorrectionSection, ShareSection } from "@/lib/sharing";
import { samplePropertyWorkspace } from "@/lib/sample";

const blank = (): OwnerEntryInput => ({ date: todayInIndia(), kind: "Repair", title: "", provider: null, actualCost: null, warranty: null, documentIds: [] });

/** The owner adds work done (SSOT 12). It shows as owner reported until our team checks an attached document. */
function AddEntry({ propertyId, documents, onChanged }: { propertyId: string; documents: PropertyDocument[]; onChanged: () => Promise<void> }) {
  const api = useCustomerApi();
  const [entry, setEntry] = useState<OwnerEntryInput>(blank);
  const [cost, setCost] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const input: OwnerEntryInput = { ...entry, title: entry.title.trim(), actualCost: parseRupees(cost) };
  const problems = entry.title ? ownerEntryProblems(input, todayInIndia(), documents.map((d) => d.id)) : [];
  const set = <K extends keyof OwnerEntryInput>(key: K, value: OwnerEntryInput[K]) => setEntry((e) => ({ ...e, [key]: value }));
  const submit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await api.addPassportEntry(propertyId, input);
      setEntry(blank());
      setCost("");
      setMessage({ ok: true, text: "Added to the Passport as owner reported. We mark it as document recorded once we have checked an attached document." });
      await onChanged();
    } catch (e) {
      setMessage({ ok: false, text: (e as ApiError).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: space.sm, borderTopWidth: 1, borderColor: color.line, paddingTop: space.md }}>
      <Text style={type.heading} accessibilityRole="header">Add work done to the property</Text>
      <Text style={type.small}>Repairs, renovations, maintenance and warranties. Attach the invoice or warranty card if you have uploaded it under Documents.</Text>
      <Field label="What was done" value={entry.title} maxLength={160} onChangeText={(t) => set("title", t)} />
      <Choices label="Kind" wrap>
        {OWNER_ENTRY_KINDS.map((k: OwnerEntryKind) => <Chip key={k} label={k} on={entry.kind === k} onPress={() => set("kind", k)} />)}
      </Choices>
      <Field label="Date (YYYY-MM-DD)" value={entry.date} maxLength={10} keyboardType="numbers-and-punctuation" onChangeText={(t) => set("date", t)} />
      <Field label="Done by (optional)" value={entry.provider ?? ""} maxLength={120} onChangeText={(t) => set("provider", t || null)} />
      <Field label="Amount paid, ₹ (optional)" value={cost} keyboardType="numeric" onChangeText={setCost} />
      <Field label="Warranty (optional)" value={entry.warranty ?? ""} maxLength={300} placeholder="e.g. 5 years on waterproofing, until Oct 2031" onChangeText={(t) => set("warranty", t || null)} />
      {documents.length > 0 && (
        <Choices label="Supporting documents">
          {documents.map((d) => (
            <Chip key={d.id} role="checkbox" label={`${d.type}${d.documentDate ? ` · ${formatDate(d.documentDate)}` : ""} · ${d.source}`} on={entry.documentIds.includes(d.id)} onPress={() => set("documentIds", toggleId(entry.documentIds, d.id))} />
          ))}
        </Choices>
      )}
      {problems.map((p) => <Text key={p} style={[type.small, { color: color.orange }]}>{p}</Text>)}
      {message && <Banner tone={message.ok ? "ok" : "bad"}>{message.text}</Banner>}
      <Button label="Add to the Passport" busy={busy} disabled={!entry.title.trim() || problems.length > 0} onPress={() => void submit()} />
    </View>
  );
}

/** The property's history (SSOT 12): each record says how it is known; owner-reported is never shown as verified. */
export default function Passport() {
  const { propertyId = "" } = useLocalSearchParams<{ propertyId: string }>();
  const api = useCustomerApi();
  const [busy, setBusy] = useState<string | null>(null);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const { data: w, error, loading, reload } = useResource<PropertyWorkspace>(`/v1/properties/${encodeURIComponent(propertyId)}/workspace`, samplePropertyWorkspace, true);
  if (!w && loading) return <Loading label="Loading the Passport…" />;
  if (!w) return <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.md }}><Banner tone="bad">{error?.message ?? "The Passport could not be loaded."}</Banner></View>;
  const editable = !w.isSample && !sampleMode;
  const withdraw = async (entryId: string) => {
    setBusy(entryId);
    setWithdrawError(null);
    try {
      await api.withdrawPassportEntry(w.property.id, entryId);
      await reload();
    } catch (e) {
      setWithdrawError((e as ApiError).message);
    } finally {
      setBusy(null);
    }
  };
  const events = [...w.records.passport].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.sm }} keyboardShouldPersistTaps="handled">
      {(w.isSample || sampleMode) && <SampleTag />}
      <Text style={type.body}>{w.property.title}: what has happened to this property, and how each record is known.</Text>
      {events.length === 0 && <Text style={type.body}>No records yet. The inspection report is added here when it is delivered.</Text>}
      {events.map((e) => (
        <View key={e.id} style={{ borderWidth: 1, borderColor: color.line, borderLeftWidth: 3, borderLeftColor: e.verification === "OWNER_REPORTED" ? color.orange : color.blue, backgroundColor: color.surface, padding: space.md, gap: 4 }}>
          <Text style={type.kicker}>{formatDate(e.date).toUpperCase()} · {e.kind.toUpperCase()}</Text>
          <Text style={type.strong}>{e.title}</Text>
          <Text style={type.small}>{recordVerificationLabel[e.verification]}{e.provider ? ` · ${e.provider}` : ""}</Text>
          {e.actualCost !== null && <Text style={type.small}>Actual cost {formatInr(e.actualCost)}{e.verification === "OWNER_REPORTED" ? " (owner reported)" : ""}</Text>}
          {e.warranty && <Text style={type.small}>Warranty: {e.warranty}</Text>}
          {e.documents.length > 0 && <Text style={type.small}>Documents: {e.documents.join(", ")}</Text>}
          {e.corrections?.map((c) => <Text key={c.acceptedAt} style={[type.small, { color: color.cyan }]}>Corrected {formatDate(c.acceptedAt)}: {c.text}</Text>)}
          {editable && e.ownerEntry && <Button label="Withdraw my entry" kind="ghost" busy={busy === e.id} disabled={busy !== null} onPress={() => void withdraw(e.id)} />}
        </View>
      ))}
      {withdrawError && <Banner tone="bad">{withdrawError}</Banner>}
      {editable && <AddEntry propertyId={w.property.id} documents={w.records.documents} onChanged={reload} />}
      {editable && <ShareSection propertyId={w.property.id} />}
      {editable && <CorrectionSection propertyId={w.property.id} events={w.records.passport} documents={w.records.documents} onChanged={reload} />}
    </ScrollView>
  );
}
