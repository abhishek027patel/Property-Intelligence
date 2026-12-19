import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { INTAKE_CONSENT, INTAKE_INTENTS, INTAKE_PROPERTY_TYPES, INTAKE_SOURCES, type IntakeIntent, type IntakePropertyType, type IntakeSourceMode } from "@pi/domain/intake";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button } from "@pi/mobile-kit/ui";
import { sampleMode } from "@/lib/config";
import { useCustomerApi } from "@/lib/customer";

function Choices<T extends string>({ label, options, value, onChange, names }: { label: string; options: readonly T[]; value: T; onChange: (v: T) => void; names?: Record<T, string> }) {
  return (
    <View style={{ gap: space.xs }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={type.kicker}>{label.toUpperCase()}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {options.map((o) => {
          const on = o === value;
          return (
            <Pressable key={o} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: space.md, borderWidth: 1, borderColor: on ? color.blue : color.line2, backgroundColor: on ? color.raised : "transparent" }}>
              <Text style={{ color: on ? color.text : color.soft, fontSize: 15, fontWeight: on ? "600" : "400" }}>{names ? names[o] : o}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Field({ label, value, onChange, placeholder, keyboard, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; keyboard?: "default" | "number-pad" | "url"; hint?: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text style={type.kicker}>{label.toUpperCase()}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={color.muted} keyboardType={keyboard} autoCapitalize={keyboard === "url" ? "none" : "sentences"} style={{ minHeight: 48, borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, color: color.text, fontSize: 16, paddingHorizontal: space.md }} />
      {hint && <Text style={type.small}>{hint}</Text>}
    </View>
  );
}

const SOURCE_NAMES = Object.fromEntries(INTAKE_SOURCES.map((s) => [s.mode, s.label])) as Record<IntakeSourceMode, string>;

/** Add a property (SSOT 84), with the same choices and confirmation as the websites. Then book an inspection. */
export default function AddProperty() {
  const api = useCustomerApi();
  const [mode, setMode] = useState<IntakeSourceMode>("address");
  const [source, setSource] = useState("");
  const [propertyType, setPropertyType] = useState<IntakePropertyType>("Apartment");
  const [intent, setIntent] = useState<IntakeIntent>("Considering purchase");
  const [city, setCity] = useState("");
  const [bedrooms, setBedrooms] = useState("");
  const [area, setArea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = INTAKE_SOURCES.find((s) => s.mode === mode) ?? INTAKE_SOURCES[0];

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await api.createProperty({
        sourceMode: mode,
        source: source.trim(),
        propertyType,
        intent,
        ...(city.trim() ? { city: city.trim() } : {}),
        ...(bedrooms.trim() ? { bedrooms: bedrooms.trim() } : {}),
        ...(area.trim() ? { area: area.trim() } : {}),
        consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() },
      });
      router.replace({ pathname: "/properties/[propertyId]/book", params: { propertyId: created.id } });
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.lg }} keyboardShouldPersistTaps="handled">
      {sampleMode && <Banner tone="info">Sample mode: adding a property needs the real service. Nothing is sent from this build.</Banner>}
      <Choices label="How do you know the property?" options={INTAKE_SOURCES.map((s) => s.mode)} names={SOURCE_NAMES} value={mode} onChange={(m) => { setMode(m); setSource(""); }} />
      <Field label={current.label} value={source} onChange={setSource} keyboard={mode === "url" ? "url" : "default"} hint={current.hint} />
      <Choices label="What kind of property?" options={INTAKE_PROPERTY_TYPES} value={propertyType} onChange={setPropertyType} />
      <Choices label="What are you doing with it?" options={INTAKE_INTENTS} value={intent} onChange={setIntent} />
      <Field label="City" value={city} onChange={setCity} placeholder="e.g. Indore" hint="Prices and availability depend on the city." />
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <View style={{ flex: 1 }}><Field label="Bedrooms (optional)" value={bedrooms} onChange={setBedrooms} keyboard="number-pad" /></View>
        <View style={{ flex: 1 }}><Field label="Area, sq ft (optional)" value={area} onChange={setArea} keyboard="number-pad" /></View>
      </View>
      <Text style={type.small}>{INTAKE_CONSENT}</Text>
      {error && <Banner tone="bad">{error}</Banner>}
      <Button label="Add the property" busy={busy} disabled={sampleMode || source.trim().length < 3} onPress={() => void create()} />
    </ScrollView>
  );
}
