import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import {
  blankComparable,
  DECISION_FIELDS,
  figureSourceLabel,
  formToInputs,
  inputsToForm,
  MAX_COMPARABLES,
  NEGOTIATION_DISCLAIMER,
  negotiationStatusText,
  statementKindLabel,
  type Decision,
  type DecisionForm,
  type DecisionView,
} from "@pi/domain/decision";
import { formatDateTime } from "@pi/domain/format";
import { sampleDecision, sampleDecisionInputs } from "@pi/domain/sample-decision";
import { confidenceLabel, formatInrRange, repairsText } from "@pi/domain/trust";
import { useResource } from "@pi/mobile-kit/api";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { useCustomerApi } from "@/lib/customer";
import { todayInIndia } from "@/lib/entry-core";
import { Field } from "@/lib/form";
import { samplePropertyWorkspace } from "@/lib/sample";

const card = { borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: space.sm } as const;
const sampleView: DecisionView = { inputs: sampleDecisionInputs, updatedAt: null, decision: sampleDecision(samplePropertyWorkspace) };

function Kind({ label }: { label: string }) {
  return <Text style={{ color: color.cyan, fontSize: 12, fontWeight: "600" }}>{label.toUpperCase()}</Text>;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
      <Text style={[type.small, { flex: 1 }]}>{label}</Text>
      <Text style={[type.strong, { flexShrink: 1, textAlign: "right" }]}>{value}</Text>
    </View>
  );
}

function Result({ d }: { d: Decision }) {
  const n = d.negotiation;
  const r = d.record;
  const [record, setRecord] = useState(false);
  return (
    <>
      <View style={card}>
        <Text style={type.kicker}>TOTAL COST · {confidenceLabel[d.confidence.band].toUpperCase()}</Text>
        <Text style={[type.body, { color: color.text }]}>{r.decision}</Text>
        <Row label="Cash needed now" value={d.cashNow ? formatInrRange(d.cashNow) : "Add the price"} />
        {d.ownFundsNow && <Row label="Your own money after the loan" value={formatInrRange(d.ownFundsNow)} />}
        <Row label="Running costs over 5 years" value={formatInrRange(d.fiveYearRunning)} />
        <Row label="Total over 5 years" value={d.fiveYearTotal ? formatInrRange(d.fiveYearTotal) : "Add the price"} />
        <Text style={type.small}>{d.confidence.basis}.</Text>
      </View>

      <View style={card}>
        <Text style={type.heading} accessibilityRole="header">Every figure</Text>
        {d.lines.map((l) => (
          <View key={l.label} style={{ gap: 2, borderTopWidth: 1, borderColor: color.line, paddingTop: space.xs, borderStyle: l.optional ? "dashed" : "solid" }}>
            <Row label={`${l.label}${l.optional ? " (optional, not in totals)" : ""}`} value={formatInrRange(l.range)} />
            <Text style={type.small}>{l.horizon === "CASH_NOW" ? "Now" : "Over 5 years"} · {statementKindLabel[l.kind]} · {figureSourceLabel[l.source]}</Text>
            <Text style={type.small}>{l.basis}</Text>
          </View>
        ))}
      </View>

      <View style={card}>
        <Text style={type.heading} accessibilityRole="header">Risks</Text>
        {d.risks.length === 0 && <Text style={type.body}>No critical or high findings, and nothing waiting for a professional opinion.</Text>}
        {d.risks.map((x) => (
          <View key={x.text} style={{ gap: 2 }}>
            <Kind label={statementKindLabel[x.kind]} />
            <Text style={type.body}>{x.text}</Text>
          </View>
        ))}
      </View>

      <View style={card}>
        <Text style={type.heading} accessibilityRole="header">Not known yet</Text>
        {d.unknowns.map((u) => <Text key={u} style={type.body}>• {u}</Text>)}
      </View>

      <View style={card}>
        <Text style={type.heading} accessibilityRole="header">Next steps</Text>
        <Kind label={statementKindLabel.RECOMMENDATION} />
        {d.nextActions.map((a, i) => <Text key={a.text} style={type.body}>{i + 1}. {a.text}</Text>)}
      </View>

      <View style={[card, { borderColor: color.blue }]}>
        <Text style={type.heading} accessibilityRole="header">Negotiation view</Text>
        <Text style={type.body}>{negotiationStatusText[n.status]}</Text>
        {n.comparableRange && <Text style={type.body}>Comparable sales ({n.comparableCount}{n.sizeAdjusted ? ", per square foot" : ""}): {formatInrRange(n.comparableRange)} · estimated repairs {repairsText(n.remediation)}</Text>}
        {n.indicativeRange && (
          <View style={{ gap: 2 }}>
            <Kind label={statementKindLabel.RECOMMENDATION} />
            <Text style={type.strong}>Indicative range {formatInrRange(n.indicativeRange)}</Text>
          </View>
        )}
        <Text style={type.small}>How it is worked out: {n.formula} Confidence: {confidenceLabel[n.confidence.band]} ({n.confidence.basis}).</Text>
        <Text style={type.small}>{NEGOTIATION_DISCLAIMER}</Text>
      </View>

      <Button label={record ? "Hide the decision record" : "Show the decision record"} kind="ghost" onPress={() => setRecord(!record)} />
      {record && (
        <View style={card}>
          <Text style={type.kicker}>WHY</Text>
          {r.why.map((w) => <Text key={w} style={type.body}>• {w}</Text>)}
          <Text style={type.kicker}>EVIDENCE</Text>
          <Text style={type.body}>{r.evidence.join(", ") || "None"}</Text>
          <Text style={type.kicker}>YOUR FIGURES</Text>
          {r.inputs.length ? r.inputs.map((i) => <Text key={i.label} style={type.body}>{i.label}: {i.value}</Text>) : <Text style={type.body}>None yet</Text>}
          <Text style={type.kicker}>ASSUMPTIONS</Text>
          {r.assumptions.map((a) => <Text key={a} style={type.body}>• {a}</Text>)}
          <Text style={type.kicker}>RULES VERSION</Text>
          <Text style={type.body}>{r.rulesVersion}</Text>
          <Text style={type.kicker}>HUMAN REVIEW</Text>
          <Text style={type.body}>{r.humanReview}</Text>
          <Text style={type.small}>Worked out {formatDateTime(r.computedAt)}</Text>
        </View>
      )}
    </>
  );
}

function Figures({ propertyId, initial, onSaved }: { propertyId: string; initial: DecisionForm; onSaved: () => Promise<void> }) {
  const api = useCustomerApi();
  const [form, setForm] = useState<DecisionForm>(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { problems } = formToInputs(form, todayInIndia());
  const set = (k: keyof DecisionForm, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const setComp = (n: number, k: keyof DecisionForm["comparables"][number], v: string) => setForm((f) => ({ ...f, comparables: f.comparables.map((c, i) => (i === n ? { ...c, [k]: v } : c)) }));
  const save = async () => {
    const { inputs, problems: p } = formToInputs(form, todayInIndia());
    if (p.length) return;
    setBusy(true);
    setMessage(null);
    try {
      await api.saveDecisionInputs(propertyId, inputs);
      await onSaved();
      setMessage({ ok: true, text: "Saved. The totals use your figures." });
    } catch (e) {
      setMessage({ ok: false, text: (e as ApiError).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={card}>
      <Text style={type.heading} accessibilityRole="header">Your purchase figures</Text>
      <Text style={type.small}>Only you see these. Leave anything you do not know empty: it is listed as not known, never guessed.</Text>
      {DECISION_FIELDS.map((f) => (
        <View key={f.key} style={{ gap: 2 }}>
          <Field label={`${f.label} (${f.unit})`} value={form[f.key]} keyboardType="decimal-pad" onChangeText={(t) => set(f.key, t)} />
          <Text style={type.small}>{f.hint}</Text>
        </View>
      ))}
      <Text style={type.strong}>Home loan (optional)</Text>
      <Field label="Loan amount (₹)" value={form.loanAmount} keyboardType="decimal-pad" onChangeText={(t) => set("loanAmount", t)} />
      <Field label="Interest rate (% a year)" value={form.loanRate} keyboardType="decimal-pad" onChangeText={(t) => set("loanRate", t)} />
      <Field label="Term (years)" value={form.loanYears} keyboardType="number-pad" onChangeText={(t) => set("loanYears", t)} />
      <Text style={type.strong}>Optional spend (not in the totals)</Text>
      <Field label="Interiors from (₹)" value={form.interiorsMin} keyboardType="decimal-pad" onChangeText={(t) => set("interiorsMin", t)} />
      <Field label="Interiors to (₹)" value={form.interiorsMax} keyboardType="decimal-pad" onChangeText={(t) => set("interiorsMax", t)} />
      <Field label="Furniture from (₹)" value={form.furnitureMin} keyboardType="decimal-pad" onChangeText={(t) => set("furnitureMin", t)} />
      <Field label="Furniture to (₹)" value={form.furnitureMax} keyboardType="decimal-pad" onChangeText={(t) => set("furnitureMax", t)} />
      <Text style={type.strong}>Comparable sales (optional)</Text>
      <Text style={type.small}>Recent sales of similar homes nearby, with where each figure came from. Shown as you entered them; we do not check them.</Text>
      {form.comparables.map((c, n) => (
        <View key={n} style={{ gap: space.xs, borderTopWidth: 1, borderColor: color.line, paddingTop: space.sm }}>
          <Field label={`Sale ${n + 1} price (₹)`} value={c.price} keyboardType="decimal-pad" onChangeText={(t) => setComp(n, "price", t)} />
          <Field label={`Sale ${n + 1} area (sq ft, optional)`} value={c.areaSqft} keyboardType="decimal-pad" onChangeText={(t) => setComp(n, "areaSqft", t)} />
          <Field label={`Sale ${n + 1} date (YYYY-MM-DD)`} value={c.date} maxLength={10} keyboardType="numbers-and-punctuation" onChangeText={(t) => setComp(n, "date", t)} />
          <Field label={`Sale ${n + 1} source`} value={c.source} maxLength={200} onChangeText={(t) => setComp(n, "source", t)} />
          <Button label={`Remove sale ${n + 1}`} kind="ghost" onPress={() => setForm((f) => ({ ...f, comparables: f.comparables.filter((_, i) => i !== n) }))} />
        </View>
      ))}
      {form.comparables.length < MAX_COMPARABLES && <Button label="Add a comparable sale" kind="ghost" onPress={() => setForm((f) => ({ ...f, comparables: [...f.comparables, blankComparable()] }))} />}
      {problems.map((p) => <Text key={p} style={[type.small, { color: color.orange }]}>{p}</Text>)}
      {message && <Banner tone={message.ok ? "ok" : "bad"}>{message.text}</Banner>}
      <Button label="Save my figures" busy={busy} disabled={problems.length > 0} onPress={() => void save()} />
    </View>
  );
}

/** Decision engine (SSOT 11, 15, 16): what the property will really cost, what is not known, and the record. */
export default function DecisionScreen() {
  const { propertyId = "" } = useLocalSearchParams<{ propertyId: string }>();
  const { data, error, loading, reload } = useResource<DecisionView>(`/v1/properties/${encodeURIComponent(propertyId)}/decision`, sampleView);
  const [editing, setEditing] = useState(false);
  if (!data && loading) return <Loading label="Working out the total cost…" />;
  if (!data) return <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.md }}><Banner tone="bad">{error?.message ?? "The decision view could not be loaded."}</Banner></View>;
  const editable = !sampleMode;
  const showForm = editable && (editing || data.inputs === null);
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }} keyboardShouldPersistTaps="handled">
      {sampleMode && <SampleTag />}
      {editable && data.inputs !== null && !editing && (
        <Button label={`Change my figures${data.updatedAt ? ` (saved ${formatDateTime(data.updatedAt)})` : ""}`} kind="ghost" onPress={() => setEditing(true)} />
      )}
      {showForm && (
        <Figures
          propertyId={propertyId}
          initial={inputsToForm(data.inputs)}
          onSaved={async () => {
            await reload();
            setEditing(false);
          }}
        />
      )}
      <Result d={data.decision} />
      <Text style={type.small}>Decision support only: not financial, legal or valuation advice. An estimate is not a quote; a quote is not the actual cost.</Text>
    </ScrollView>
  );
}
