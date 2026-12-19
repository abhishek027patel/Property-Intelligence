import type { ReactNode } from "react";
import { Pressable, Text, TextInput, View, type TextInputProps } from "react-native";
import { color, space, type } from "@pi/mobile-kit/theme";

/** One choice in a group (radio) or a toggle (checkbox). At least 44 pt high. */
export function Chip({ label, on, onPress, role = "radio", disabled = false }: { label: string; on: boolean; onPress: () => void; role?: "radio" | "checkbox"; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: space.md, paddingVertical: space.xs, borderWidth: 1, borderColor: on ? color.blue : color.line2, backgroundColor: on ? color.raised : "transparent", opacity: disabled ? 0.5 : 1 }}
    >
      <Text style={{ color: on ? color.text : color.soft, fontSize: 15 }}>{role === "checkbox" ? (on ? "☑ " : "☐ ") : ""}{label}</Text>
    </Pressable>
  );
}

export function Choices({ label, children, wrap = false }: { label: string; children: ReactNode; wrap?: boolean }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text style={type.kicker}>{label.toUpperCase()}</Text>
      <View accessibilityLabel={label} style={wrap ? { flexDirection: "row", flexWrap: "wrap", gap: space.sm } : { gap: space.sm }}>{children}</View>
    </View>
  );
}

/** A labelled text field; the label is visible and read out. */
export function Field({ label, multiline = false, ...rest }: { label: string } & TextInputProps) {
  return (
    <View style={{ gap: space.xs }}>
      <Text style={type.kicker}>{label.toUpperCase()}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={color.muted}
        multiline={multiline}
        style={{ minHeight: multiline ? 96 : 48, borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, color: color.text, fontSize: 16, paddingHorizontal: space.md, paddingVertical: multiline ? space.sm : 0, textAlignVertical: multiline ? "top" : "center" }}
        {...rest}
      />
    </View>
  );
}
