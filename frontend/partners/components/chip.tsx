/** A status as words with a small dot; the colour only repeats what the words say. */
export default function Chip({ label, tone }: { label: string; tone: "good" | "wait" | "bad" | "info" | "plain" }) {
  return <span className={`pp-chip${tone === "plain" ? "" : ` is-${tone}`}`}>{label}</span>;
}
