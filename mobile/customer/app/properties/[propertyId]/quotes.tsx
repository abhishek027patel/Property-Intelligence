import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { formatDate, formatDateTime } from "@pi/domain/format";
import type { Finding, PropertyWorkspace } from "@pi/domain/property";
import { sampleQuoteRequest } from "@pi/domain/sample-quotes";
import { formatInrRange } from "@pi/domain/trust";
import {
  actualCostInr,
  CATEGORIES_FOR_SYSTEM,
  formatRupees,
  MAX_SHARED_PHOTOS,
  PROJECT_STATUS_LABELS,
  QUOTE_REQUEST_STATUS_LABELS,
  VENDOR_STATE_LABELS,
  type CustomerQuote,
  type CustomerQuoteRequest,
  type Project,
  type ProjectAction,
  type ServiceCategory,
  type VendorStates,
} from "@pi/domain/vendors";
import { useResource } from "@pi/mobile-kit/api";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { downloadAndShare, useCustomerApi } from "@/lib/customer";
import { todayInIndia, toggleId } from "@/lib/entry-core";
import { Chip, Choices, Field } from "@/lib/form";
import { samplePropertyWorkspace } from "@/lib/sample";

type Notify = (text: string, ok: boolean) => void;

const AGAINST: Record<NonNullable<CustomerQuote["againstEstimate"]>, string> = {
  below: "Below the platform estimate",
  within: "Within the platform estimate",
  above: "Above the platform estimate",
};

const card = { borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: space.sm } as const;

const confirm = (title: string, text: string, ok: string) =>
  new Promise<boolean>((resolve) => Alert.alert(title, text, [{ text: "Cancel", style: "cancel", onPress: () => resolve(false) }, { text: ok, onPress: () => resolve(true) }], { cancelable: true, onDismiss: () => resolve(false) }));

/** The five vendor states, each on its own line: never one badge or score (SSOT 37). */
function States({ s }: { s: VendorStates | null }) {
  if (!s) return <Text style={type.small}>Vendor details unavailable.</Text>;
  const rows: [string, string, boolean][] = [
    [VENDOR_STATE_LABELS.registered, "Yes", true],
    [VENDOR_STATE_LABELS.verified, s.verified.yes ? "Business checked by staff" : "Not checked yet", s.verified.yes],
    [VENDOR_STATE_LABELS.licensed, s.licensed.categories.length ? s.licensed.categories.join(", ") : "No licence on record", s.licensed.categories.length > 0],
    [VENDOR_STATE_LABELS.platformApproved, s.platformApproved.yes ? "Yes" : "No", s.platformApproved.yes],
    [VENDOR_STATE_LABELS.historicallyVerified, `${s.historicallyVerified.confirmedCompletions} of ${s.historicallyVerified.needed} confirmed jobs`, s.historicallyVerified.yes],
  ];
  return (
    <View style={{ gap: 2, borderTopWidth: 1, borderColor: color.line, paddingTop: space.xs }}>
      {rows.map(([label, value, ok]) => (
        <View key={label} style={{ flexDirection: "row", gap: space.sm }}>
          <Text style={[type.small, { flex: 1 }]}>{label}</Text>
          <Text style={[type.small, { flex: 1, color: ok ? color.green : color.soft }]}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

function QuoteCard({ q, estimate, onAccept }: { q: CustomerQuote; estimate: CustomerQuoteRequest["estimate"]; onAccept: (() => void) | null }) {
  return (
    <View style={[card, { backgroundColor: color.raised }]}>
      <Text style={type.kicker}>VENDOR QUOTE · VERSION {q.version}</Text>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
        <Text style={[type.strong, { flex: 1 }]}>{q.vendorName}</Text>
        <Text style={type.strong}>{formatRupees(q.totalInr)}</Text>
      </View>
      <Text style={type.small}>
        {q.gstIncluded ? "Including GST" : "GST extra"}
        {q.againstEstimate && estimate ? ` · ${AGAINST[q.againstEstimate]} (${formatInrRange(estimate)})` : ""}
      </Text>
      {q.lines.map((l) => (
        <View key={l.description} style={{ flexDirection: "row", gap: space.sm }}>
          <Text style={[type.body, { flex: 1 }]}>{l.description}</Text>
          <Text style={type.body}>{formatRupees(l.amountInr)}</Text>
        </View>
      ))}
      <Text style={type.small}>
        Starts within {q.startWithinDays} days · about {q.durationDays} days of work · valid until {formatDate(q.validUntil)} ·{" "}
        {q.warrantyMonths > 0 ? `${q.warrantyMonths}-month warranty: ${q.warrantyTerms}` : "No warranty offered"}
      </Text>
      {q.notes ? <Text style={type.small}>{q.notes}</Text> : null}
      <States s={q.vendorStates} />
      {q.status === "ACCEPTED" && <Banner tone="ok">You accepted this quote.</Banner>}
      {onAccept && q.status === "SUBMITTED" && !q.vendorStates?.platformApproved.yes && <Text style={type.small}>This vendor cannot take on work through us right now.</Text>}
      {onAccept && q.status === "SUBMITTED" && q.vendorStates?.platformApproved.yes && <Button label="Accept this quote" onPress={onAccept} />}
    </View>
  );
}

function RequestCard({ r, live, notify }: { r: CustomerQuoteRequest; live: boolean; notify: Notify }) {
  const api = useCustomerApi();
  const accept = async (q: CustomerQuote) => {
    const yes = await confirm(
      "Accept this quote?",
      `${q.vendorName}, ${formatRupees(q.totalInr)}. They will receive your name and the phone number and e-mail you booked with. The other quotes are declined.`,
      "Accept",
    );
    if (!yes) return;
    try {
      await api.acceptQuote(r.id, q.id);
      notify(`You accepted ${q.vendorName}'s quote. They can now contact you.`, true);
    } catch (e) {
      notify((e as ApiError).message, false);
    }
  };
  const close = async () => {
    try {
      await api.closeQuoteRequest(r.id, "");
      notify("Request closed. Vendors can no longer quote.", true);
    } catch (e) {
      notify((e as ApiError).message, false);
    }
  };
  const open = r.status === "OPEN";
  return (
    <View style={card} accessibilityLabel={`Quote request ${r.id}`}>
      {!live && <SampleTag />}
      <Text style={type.kicker}>{r.id} · {r.category.toUpperCase()}{r.findingId ? ` · ${r.findingId}` : ""}</Text>
      <Text style={type.heading}>{r.title}</Text>
      <Text style={type.small}>
        {QUOTE_REQUEST_STATUS_LABELS[r.status]} · {r.invitedCount} vendors invited · {open ? `open until ${formatDate(r.expiresAt)}` : `asked ${formatDate(r.createdAt)}`}
        {r.estimate ? ` · platform estimate ${formatInrRange(r.estimate)}` : ""}
      </Text>
      <Text style={[type.small, { borderLeftWidth: 2, borderColor: color.blue, paddingLeft: space.sm }]}>{r.disclosure}</Text>
      {r.quotes.length === 0 ? (
        <Text style={type.body}>No quotes yet. Vendors usually reply within a few days.</Text>
      ) : (
        r.quotes.map((q) => <QuoteCard key={q.id} q={q} estimate={r.estimate} onAccept={live && open ? () => void accept(q) : null} />)
      )}
      {live && open && <Button label="Close this request" kind="ghost" onPress={() => void close()} />}
    </View>
  );
}

/** Findings that can go to a kind of vendor and have no open request yet. */
function AskForQuotes({ propertyId, findings, notify }: { propertyId: string; findings: Finding[]; notify: Notify }) {
  const api = useCustomerApi();
  const [findingId, setFindingId] = useState(findings[0]?.id ?? "");
  const finding = findings.find((f) => f.id === findingId) ?? null;
  const categories = finding ? CATEGORIES_FOR_SYSTEM[finding.system] : [];
  const [category, setCategory] = useState<ServiceCategory | null>(categories[0] ?? null);
  const [scope, setScope] = useState(finding ? `${finding.summary} ${finding.recommendation}.` : "");
  const [photos, setPhotos] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!finding) return null;
  const pick = (f: Finding) => {
    setFindingId(f.id);
    setCategory(CATEGORIES_FOR_SYSTEM[f.system][0] ?? null);
    setScope(`${f.summary} ${f.recommendation}.`);
    setPhotos([]);
  };
  const submit = async () => {
    if (!category) return;
    setBusy(true);
    try {
      const r = await api.requestQuotes(propertyId, { findingId: finding.id, category, title: finding.title, scope, sharedEvidenceIds: photos, consent });
      setConsent(false);
      notify(`Sent to ${r.invitedCount} approved vendors. Quotes will appear here.`, true);
    } catch (e) {
      notify((e as ApiError).message, false);
    } finally {
      setBusy(false);
    }
  };
  const shareable = finding.evidence.filter((ev) => ev.kind === "PHOTO");
  return (
    <View style={card}>
      <Text style={type.heading} accessibilityRole="header">Ask approved vendors for quotes</Text>
      <Choices label="Finding">
        {findings.map((f) => <Chip key={f.id} label={`${f.id} · ${f.title}`} on={f.id === findingId} onPress={() => pick(f)} />)}
      </Choices>
      <Choices label="Kind of work" wrap>
        {categories.map((c) => <Chip key={c} label={c} on={c === category} onPress={() => setCategory(c)} />)}
      </Choices>
      <Field label="What needs doing" value={scope} onChangeText={setScope} maxLength={2400} multiline />
      <Text style={type.small}>Do not add your name, phone number or address: vendors receive them only from the quote you accept.</Text>
      {shareable.length > 0 && (
        <Choices label={`Photos to share (up to ${MAX_SHARED_PHOTOS})`}>
          {shareable.map((ev) => (
            <Chip key={ev.id} role="checkbox" label={`${ev.id} · ${ev.caption}`} on={photos.includes(ev.id)} disabled={!photos.includes(ev.id) && photos.length >= MAX_SHARED_PHOTOS} onPress={() => setPhotos((p) => toggleId(p, ev.id, MAX_SHARED_PHOTOS))} />
          ))}
        </Choices>
      )}
      <Chip role="checkbox" on={consent} onPress={() => setConsent(!consent)} label="Share this description, the city, the property type and the chosen photos with up to five approved vendors. The platform estimate is not shown to them." />
      <Button label="Ask for quotes" busy={busy} disabled={!consent || !category || scope.trim().length === 0} onPress={() => void submit()} />
    </View>
  );
}

function ProjectCard({ p, notify }: { p: Project; notify: Notify }) {
  const api = useCustomerApi();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (action: ProjectAction, done: string) => {
    setBusy(true);
    try {
      await api.projectAction(p.id, action);
      setReason("");
      notify(done, true);
    } catch (e) {
      notify((e as ApiError).message, false);
    } finally {
      setBusy(false);
    }
  };
  const openFile = (fileId: string, name: string) =>
    downloadAndShare(`/v1/partner-files/${encodeURIComponent(fileId)}/content`, name, name).catch((e: ApiError) => notify(e.message, false));
  const paid = actualCostInr(p);
  const canDispute = p.status === "IN_PROGRESS" || p.status === "COMPLETED";
  const reasonOk = reason.trim().length >= 5;
  return (
    <View style={card} accessibilityLabel={`Project ${p.id}`}>
      <Text style={type.kicker}>{p.id} · {p.vendorName.toUpperCase()}</Text>
      <Text style={type.heading}>{p.title}</Text>
      <Text style={type.small}>{PROJECT_STATUS_LABELS[p.status]} · agreed price {formatRupees(p.contractInr)} · paid so far {paid === null ? "nothing yet" : formatRupees(paid)}</Text>
      <Text style={[type.small, { borderLeftWidth: 2, borderColor: color.blue, paddingLeft: space.sm }]}>
        The agreed price is the accepted quote. Paid so far counts the invoices you marked paid, with GST. Payments are made directly to the vendor.
      </Text>
      {p.milestones.map((m) => (
        <View key={m.id} style={{ gap: space.xs }}>
          <Text style={type.body}>{m.title} · {formatRupees(m.amountInr)} · due {formatDate(m.dueOn)} · {m.status === "PLANNED" ? "planned" : m.status === "DONE" ? "vendor says done" : "you confirmed"}</Text>
          {m.status === "DONE" && <Button label={`Confirm: ${m.title}`} kind="ghost" disabled={busy} onPress={() => void run({ type: "CONFIRM_MILESTONE", milestoneId: m.id }, `${m.title}: confirmed.`)} />}
        </View>
      ))}
      {p.invoices.map((i) => (
        <View key={i.id} style={{ gap: space.xs }}>
          <Text style={type.body}>
            Invoice {i.number} · {formatRupees(i.amountInr)} + GST {formatRupees(i.gstInr)} · {i.status === "PAID" ? `paid ${i.paidOn ? formatDate(i.paidOn) : ""}` : i.status === "DISPUTED" ? "disputed" : "not paid yet"}
          </Text>
          {i.fileId && <Button label={`Open invoice ${i.number}`} kind="ghost" onPress={() => void openFile(i.fileId ?? "", `invoice-${i.number}`)} />}
          {i.status === "ISSUED" && (
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <View style={{ flex: 1 }}><Button label="I paid this" kind="ghost" disabled={busy} onPress={() => void run({ type: "MARK_INVOICE_PAID", invoiceId: i.id, paidOn: todayInIndia() }, `Invoice ${i.number} marked paid.`)} /></View>
              <View style={{ flex: 1 }}><Button label="Dispute" kind="danger" disabled={busy || !reasonOk} onPress={() => void run({ type: "DISPUTE_INVOICE", invoiceId: i.id, reason }, `Invoice ${i.number} disputed.`)} /></View>
            </View>
          )}
        </View>
      ))}
      {p.completion.map((c) => (
        <View key={c.fileId} style={{ gap: space.xs }}>
          <Text style={type.body}>Completion evidence · {c.note || c.fileName} · {formatDateTime(c.uploadedAt)}</Text>
          <Button label="Open" kind="ghost" onPress={() => void openFile(c.fileId, c.fileName)} />
        </View>
      ))}
      {p.warranty && <Text style={type.small}>Warranty: {p.warranty.months} months, {formatDate(p.warranty.startsOn)} to {formatDate(p.warranty.endsOn)}. {p.warranty.terms}</Text>}
      {p.status === "COMPLETED" && <Button label="Confirm the work is complete" disabled={busy} onPress={() => void run({ type: "CONFIRM_COMPLETION" }, "Completion confirmed. It is now in your Property Passport as owner reported.")} />}
      {(canDispute || p.invoices.some((i) => i.status === "ISSUED")) && (
        <View style={{ gap: space.sm }}>
          <Field label="If something is wrong, say what" value={reason} onChangeText={setReason} maxLength={600} multiline />
          {canDispute && <Button label="Raise a dispute about the work" kind="danger" disabled={busy || !reasonOk} onPress={() => void run({ type: "DISPUTE", reason }, "Dispute raised. Our team will look at both sides.")} />}
        </View>
      )}
    </View>
  );
}

/** Quotes and projects for one property (SSOT 37), as on the websites. Sample mode: a labelled, read-only example. */
export default function Quotes() {
  const { propertyId = "" } = useLocalSearchParams<{ propertyId: string }>();
  const api = useCustomerApi();
  const ws = useResource<PropertyWorkspace>(`/v1/properties/${encodeURIComponent(propertyId)}/workspace`, samplePropertyWorkspace, true);
  const [requests, setRequests] = useState<CustomerQuoteRequest[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const live = !sampleMode && ws.data !== null && !ws.data.isSample;

  const load = useCallback(async () => {
    if (!live) return;
    try {
      const [r, p] = await Promise.all([api.quoteRequests(propertyId), api.myProjects()]);
      setRequests(r);
      setProjects(p.filter((x) => x.propertyId === propertyId));
      setLoadError(null);
    } catch (e) {
      setLoadError((e as ApiError).message);
    }
  }, [api, live, propertyId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() waits for the server before it sets anything
    void load();
  }, [load]);

  const notify: Notify = (text, ok) => {
    setMessage({ text, ok });
    if (ok) void load();
  };

  if (!ws.data && ws.loading) return <Loading label="Loading…" />;
  if (!ws.data) return <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.md }}><Banner tone="bad">{ws.error?.message ?? "This property could not be loaded."}</Banner></View>;
  const taken = new Set((requests ?? []).filter((r) => r.status === "OPEN" && r.findingId).map((r) => r.findingId ?? ""));
  const eligible = ws.data.report.findings.filter((f) => CATEGORIES_FOR_SYSTEM[f.system].length > 0 && !taken.has(f.id));

  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }} keyboardShouldPersistTaps="handled">
      <Text style={type.body}>Ask approved vendors to quote for a finding. Quotes are compared with the platform estimate; neither is the actual cost until work is done and paid.</Text>
      {message && <Banner tone={message.ok ? "ok" : "bad"}>{message.text}</Banner>}
      {!live ? (
        <RequestCard r={sampleQuoteRequest} live={false} notify={notify} />
      ) : (
        <>
          {loadError && <Banner tone="bad">{loadError}</Banner>}
          {requests === null && !loadError && <Loading label="Loading quotes…" />}
          {projects.map((p) => <ProjectCard key={p.id} p={p} notify={notify} />)}
          {(requests ?? []).map((r) => <RequestCard key={r.id} r={r} live notify={notify} />)}
          {requests && eligible.length > 0 && <AskForQuotes key={[...taken].join(",")} propertyId={propertyId} findings={eligible} notify={notify} />}
        </>
      )}
    </ScrollView>
  );
}
