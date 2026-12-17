import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type PressableProps } from "react-native";
import { color, space, type } from "@/lib/theme";

/** Visible label for illustrative content (AGENTS.md: sample figures are always labelled). */
export function SampleTag() {
  return (
    <View style={styles.sample} accessibilityRole="text" accessibilityLabel="Sample data">
      <Text style={styles.sampleText}>SAMPLE DATA</Text>
    </View>
  );
}

export function Banner({ tone, children }: { tone: "info" | "bad" | "ok"; children: ReactNode }) {
  const border = tone === "bad" ? color.red : tone === "ok" ? color.green : color.blue;
  return (
    <View style={[styles.banner, { borderLeftColor: border }]} accessibilityRole={tone === "bad" ? "alert" : "text"}>
      <Text style={type.body}>{children}</Text>
    </View>
  );
}

export function Button({ label, kind = "primary", busy = false, ...rest }: { label: string; kind?: "primary" | "ghost" | "danger"; busy?: boolean } & Omit<PressableProps, "children">) {
  const disabled = Boolean(rest.disabled) || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy }}
      {...rest}
      disabled={disabled}
      style={({ pressed }) => [styles.button, styles[kind], pressed && styles.pressed, disabled && styles.disabled]}
    >
      {busy ? <ActivityIndicator color={color.text} /> : <Text style={[styles.buttonText, kind === "ghost" && { color: color.text }]}>{label}</Text>}
    </Pressable>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <View style={styles.center} accessibilityLabel={label}>
      <ActivityIndicator color={color.soft} />
      <Text style={[type.small, { marginTop: space.sm }]}>{label}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  sample: { alignSelf: "flex-start", borderWidth: 1, borderColor: color.cyan, paddingHorizontal: 8, paddingVertical: 2 },
  sampleText: { color: color.cyan, fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  banner: { borderLeftWidth: 3, backgroundColor: color.raised, padding: space.md, marginVertical: space.sm },
  button: { minHeight: 48, paddingHorizontal: space.lg, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  primary: { backgroundColor: color.blueStrong, borderColor: color.blueStrong },
  ghost: { backgroundColor: "transparent", borderColor: color.line2 },
  danger: { backgroundColor: "transparent", borderColor: color.red },
  pressed: { opacity: 0.8, transform: [{ scale: 0.99 }] },
  disabled: { opacity: 0.45 },
  buttonText: { color: color.text, fontSize: 16, fontWeight: "600" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.lg, backgroundColor: color.canvas },
});
