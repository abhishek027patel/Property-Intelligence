import { useCallback, useEffect, useState } from "react";
import { Share, Text, View } from "react-native";
import {
  correctionProblems,
  correctionStatusLabel,
  NEVER_SHARED,
  SHARE_DURATIONS_DAYS,
  SHARE_RELATIONSHIPS,
  SHARE_SCOPES,
  shareInputProblems,
  shareScopeDetail,
  shareScopeLabel,
  shareStatusLabel,
  type OwnerShareView,
  type PassportCorrection,
  type ShareInput,
} from "@pi/domain/passport-sharing";
import type { PassportEvent, PropertyDocument } from "@pi/domain/property";
import { formatDate, formatDateTime } from "@pi/domain/format";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button } from "@pi/mobile-kit/ui";
import { useCustomerApi } from "@/lib/customer";
import { toggleId } from "@/lib/entry-core";
import { Chip, Choices, Field } from "@/lib/form";

const section = { gap: space.sm, borderTopWidth: 1, borderColor: color.line, paddingTop: space.md } as const;
const blank = (): ShareInput => ({ recipientName: "", relationship: "Buyer", scope: "PASSPORT", includeDocuments: false, days: 7, consent: false });

/** Share the Passport with one named person for a set time, through the phone's share sheet (SSOT 130.11). */
export function ShareSection({ propertyId }: { propertyId: string }) {
  const api = useCustomerApi();
  const [shares, setShares] = useState<OwnerShareView[] | null>(null);
  const [input, setInput] = useState<ShareInput>(blank);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    api.passportShares(propertyId).then(setShares).catch((e: ApiError) => setMessage({ ok: false, text: e.message }));
  }, [api, propertyId]);
  useEffect(load, [load]);
  const problems = input.recipientName ? shareInputProblems(input) : [];
  const set = <K extends keyof ShareInput>(k: K, v: ShareInput[K]) => setInput((i) => ({ ...i, [k]: v }));

  const create = async () => {
    setBusy(true);
    setMessage(null);
    const name = input.recipientName.trim();
    try {
      const { url } = await api.createPassportShare(propertyId, { ...input, recipientName: name });
      setInput(blank());
      load();
      // The link is shown once: hand it straight to the share sheet.
      await Share.share({ message: `Property Passport shared with you (read only): ${url}`, url });
      setMessage({ ok: true, text: `Link for ${name} created. For your security it cannot be shown again; withdraw it and make a new one if needed.` });
    } catch (e) {
      setMessage({ ok: false, text: (e as ApiError).message });
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (s: OwnerShareView) => {
    try {
      await api.revokePassportShare(propertyId, s.id);
      setMessage({ ok: true, text: `The link for ${s.recipientName} no longer works.` });
      load();
    } catch (e) {
      setMessage({ ok: false, text: (e as ApiError).message });
    }
  };

  return (
    <View style={section}>
      <Text style={type.heading} accessibilityRole="header">Share this Passport</Text>
      <Text style={type.small}>One person, read only, through a private link for a set time. You see each time it is opened and can withdraw it.</Text>
      <Field label="Who it is for" value={input.recipientName} maxLength={80} autoComplete="off" onChangeText={(t) => set("recipientName", t)} />
      <Choices label="They are your" wrap>
        {SHARE_RELATIONSHIPS.map((r) => <Chip key={r} label={r} on={input.relationship === r} onPress={() => set("relationship", r)} />)}
      </Choices>
      <Choices label="Link works for" wrap>
        {SHARE_DURATIONS_DAYS.map((d) => <Chip key={d} label={d === 1 ? "1 day" : `${d} days`} on={input.days === d} onPress={() => set("days", d)} />)}
      </Choices>
      <Choices label="What to share">
        {SHARE_SCOPES.map((s) => <Chip key={s} label={`${shareScopeLabel[s]}: ${shareScopeDetail[s]}`} on={input.scope === s} onPress={() => set("scope", s)} />)}
      </Choices>
      <Chip role="checkbox" label="Also show the names and status of my documents (not the files)" on={input.includeDocuments} onPress={() => set("includeDocuments", !input.includeDocuments)} />
      <Text style={type.small}>Never shared: {NEVER_SHARED.join("; ")}.</Text>
      <Chip role="checkbox" label={`I want to share this with ${input.recipientName.trim() || "this person"}. Anyone with the link can open it until it expires or I withdraw it.`} on={input.consent} onPress={() => set("consent", !input.consent)} />
      {problems.map((p) => <Text key={p} style={[type.small, { color: color.orange }]}>{p}</Text>)}
      {message && <Banner tone={message.ok ? "ok" : "bad"}>{message.text}</Banner>}
      <Button label="Create and share the link" busy={busy} disabled={!input.recipientName || problems.length > 0} onPress={() => void create()} />
      {shares?.map((s) => (
        <View key={s.id} style={{ gap: 2, borderWidth: 1, borderColor: color.line, padding: space.sm }}>
          <Text style={type.strong}>{s.recipientName} ({s.relationship})</Text>
          <Text style={type.small}>
            {shareScopeLabel[s.scope]}{s.includeDocuments ? " + document list" : ""} · {shareStatusLabel[s.shareStatus]}{s.shareStatus === "ACTIVE" ? ` until ${formatDateTime(s.expiresAt)}` : ""}
          </Text>
          <Text style={type.small}>Opened {s.viewCount === 0 ? "not yet" : `${s.viewCount} time${s.viewCount === 1 ? "" : "s"}, last ${formatDateTime(s.views[0] ?? s.createdAt)}`}</Text>
          {s.shareStatus === "ACTIVE" && <Button label={`Withdraw the link for ${s.recipientName}`} kind="ghost" onPress={() => void revoke(s)} />}
        </View>
      ))}
    </View>
  );
}

/** Ask for a published record to be corrected; staff decide; an accepted note shows on the record. */
export function CorrectionSection({ propertyId, events, documents, onChanged }: { propertyId: string; events: PassportEvent[]; documents: PropertyDocument[]; onChanged: () => Promise<void> }) {
  const api = useCustomerApi();
  const correctable = events.filter((e) => !e.ownerEntry);
  const [list, setList] = useState<PassportCorrection[] | null>(null);
  const [eventId, setEventId] = useState(correctable[0]?.id ?? "");
  const [text, setText] = useState("");
  const [docs, setDocs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    api.passportCorrections(propertyId).then(setList).catch((e: ApiError) => setMessage({ ok: false, text: e.message }));
  }, [api, propertyId, setMessage]);
  useEffect(load, [load]);
  if (!correctable.length) return null;
  const input = { eventId, text: text.trim(), documentIds: docs };
  const problems = text ? correctionProblems(input, events, documents.map((d) => d.id)) : [];
  const send = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await api.requestPassportCorrection(propertyId, input);
      setText("");
      setDocs([]);
      setMessage({ ok: true, text: "Sent. Our team checks the record and replies here; the original stays until then." });
      load();
      await onChanged();
    } catch (e) {
      setMessage({ ok: false, text: (e as ApiError).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={section}>
      <Text style={type.heading} accessibilityRole="header">Something wrong in the Passport?</Text>
      <Text style={type.small}>If we agree, the correction is shown on the record with the date; the original is kept.</Text>
      <Choices label="Record">
        {correctable.map((e) => <Chip key={e.id} label={`${formatDate(e.date)} · ${e.title}`} on={eventId === e.id} onPress={() => setEventId(e.id)} />)}
      </Choices>
      <Field label="What is wrong, and what it should say" value={text} maxLength={1200} multiline onChangeText={setText} />
      {documents.length > 0 && (
        <Choices label="Supporting documents (optional)">
          {documents.map((d) => <Chip key={d.id} role="checkbox" label={d.type} on={docs.includes(d.id)} onPress={() => setDocs((cur) => toggleId(cur, d.id, 5))} />)}
        </Choices>
      )}
      {problems.map((p) => <Text key={p} style={[type.small, { color: color.orange }]}>{p}</Text>)}
      {message && <Banner tone={message.ok ? "ok" : "bad"}>{message.text}</Banner>}
      <Button label="Send the request" busy={busy} disabled={!text || problems.length > 0} onPress={() => void send()} />
      {list?.map((c) => (
        <View key={c.id} style={{ gap: 2, borderWidth: 1, borderColor: color.line, padding: space.sm }}>
          <Text style={type.strong}>{c.eventTitle}</Text>
          <Text style={type.small}>{correctionStatusLabel[c.status]} · {formatDate(c.createdAt)}</Text>
          <Text style={type.body}>{c.text}</Text>
          {c.staffNote && <Text style={type.small}>Our reply: {c.staffNote}</Text>}
          {c.status === "OPEN" && <Button label="Withdraw this request" kind="ghost" onPress={() => void api.withdrawPassportCorrection(propertyId, c.id).then(load).catch((e: ApiError) => setMessage({ ok: false, text: e.message }))} />}
        </View>
      ))}
    </View>
  );
}
