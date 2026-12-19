import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { DOCUMENT_TYPES, documentStatusLabel, type DocumentType } from "@pi/domain/documents";
import { CUSTOMER_SUMMARY_LABEL } from "@pi/domain/ai-document-review";
import { formatDate } from "@pi/domain/format";
import type { MissingDocument, PropertyDocument } from "@pi/domain/property";
import { useCall, useResource } from "@pi/mobile-kit/api";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { pickDocument, uploadDocument, type PickedDocument } from "@/lib/files";
import { samplePropertyWorkspace } from "@/lib/sample";

type Docs = { documents: PropertyDocument[]; missing: MissingDocument[] };
const sampleDocs: Docs = { documents: samplePropertyWorkspace.records.documents, missing: samplePropertyWorkspace.records.missingDocuments };

/** Property documents (SSOT 21): upload from the phone and see where each stands. Review is not a title guarantee. */
export default function Documents() {
  const { propertyId = "" } = useLocalSearchParams<{ propertyId: string }>();
  const call = useCall();
  const docs = useResource<Docs>(`/v1/properties/${encodeURIComponent(propertyId)}/documents`, sampleDocs, true);
  const [type_, setType] = useState<DocumentType>("Sale deed");
  const [file, setFile] = useState<PickedDocument | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const choose = async () => {
    setMessage(null);
    const r = await pickDocument();
    if (r.ok) setFile(r.file);
    else if (r.message) setMessage({ tone: "bad", text: r.message });
  };
  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      await uploadDocument(call, propertyId, type_, file, null);
      setMessage({ tone: "ok", text: `${type_} uploaded. Our team will review it.` });
      setFile(null);
      await docs.reload();
    } catch (e) {
      setMessage({ tone: "bad", text: (e as ApiError).message });
    } finally {
      setBusy(false);
    }
  };

  if (!docs.data && docs.loading) return <Loading label="Loading documents…" />;
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.lg }}>
      {sampleMode && <SampleTag />}
      <Text style={type.body}>We check documents for consistency and gaps and can arrange professional review. This is evidence support, not a legal title guarantee.</Text>
      {docs.error && <Banner tone="bad">{docs.error.message}</Banner>}

      {!sampleMode && (
        <View style={{ gap: space.sm }}>
          <Text style={type.heading} accessibilityRole="header">Upload a document</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel="Document type">
            {DOCUMENT_TYPES.map((t) => {
              const on = t === type_;
              return (
                <Pressable key={t} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setType(t)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: space.md, borderWidth: 1, borderColor: on ? color.blue : color.line2, backgroundColor: on ? color.raised : "transparent" }}>
                  <Text style={{ color: on ? color.text : color.soft, fontSize: 14 }}>{t}</Text>
                </Pressable>
              );
            })}
          </View>
          <Button label={file ? `Chosen: ${file.name}` : "Choose a file (PDF, JPEG or PNG)"} kind="ghost" onPress={() => void choose()} />
          {message && <Banner tone={message.tone}>{message.text}</Banner>}
          <Button label="Upload" busy={busy} disabled={!file} onPress={() => void upload()} />
        </View>
      )}

      {(docs.data?.missing.length ?? 0) > 0 && (
        <View style={{ gap: space.sm }}>
          <Text style={type.heading} accessibilityRole="header">Usually needed, not received yet</Text>
          {docs.data?.missing.map((m) => (
            <View key={m.type} style={{ gap: 2 }}>
              <Text style={type.strong}>{m.type}</Text>
              <Text style={type.small}>{m.why}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={{ gap: space.sm }}>
        <Text style={type.heading} accessibilityRole="header">Received ({docs.data?.documents.length ?? 0})</Text>
        {docs.data?.documents.map((d) => (
          <View key={d.id} style={{ borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: 4 }}>
            <Text style={type.strong}>{d.type}</Text>
            <Text style={[type.small, { color: d.status === "ISSUE_IDENTIFIED" || d.status === "EXPIRED" ? color.orange : color.soft }]}>
              {documentStatusLabel[d.status]}{d.documentDate ? ` · dated ${formatDate(d.documentDate)}` : ""}
            </Text>
            {d.note && <Text style={type.small}>{d.note}</Text>}
            {d.aiSummary && (
              <View style={{ gap: 2, marginTop: space.xs }}>
                <Text style={type.body}>{d.aiSummary.summary}</Text>
                <Text style={type.small}>{CUSTOMER_SUMMARY_LABEL}</Text>
              </View>
            )}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
