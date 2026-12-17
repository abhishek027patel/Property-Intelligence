import { StyleSheet } from "react-native";

/** The platform palette (AGENTS.md, Figma direction): black canvas, no warm or gold tones. */
export const color = {
  canvas: "#000000",
  surface: "#0A0A0A",
  raised: "#111111",
  line: "#222222",
  line2: "#2A2A2A",
  text: "#FFFFFF",
  soft: "#A1A1AA",
  muted: "#82828B",
  blue: "#3B82F6",
  blueStrong: "#2563EB",
  cyan: "#22D3EE",
  green: "#22C55E",
  orange: "#F97316",
  red: "#EF4444",
};

/** Body text 15–16, nothing under 12; sizes scale with the phone's text-size setting. */
export const type = StyleSheet.create({
  kicker: { color: color.muted, fontSize: 12, letterSpacing: 1.2, fontWeight: "600" },
  title: { color: color.text, fontSize: 24, fontWeight: "700" },
  heading: { color: color.text, fontSize: 18, fontWeight: "600" },
  body: { color: color.soft, fontSize: 15, lineHeight: 22 },
  strong: { color: color.text, fontSize: 16, fontWeight: "600" },
  small: { color: color.muted, fontSize: 13, lineHeight: 18 },
});

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
