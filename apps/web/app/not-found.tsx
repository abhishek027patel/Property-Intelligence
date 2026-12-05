import Link from "next/link";
import { SAMPLE_PROPERTY_ID } from "@/lib/sample/sample-property";

export default function NotFound() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeContent: "center", gap: 16, padding: 24, textAlign: "center" }}>
      <p style={{ color: "var(--muted)", fontFamily: "var(--mono)", fontSize: 12, letterSpacing: "0.12em" }}>404 / PROPERTY NOT FOUND</p>
      <h1 style={{ margin: 0, fontSize: 40, letterSpacing: "-0.04em" }}>We don’t have this property.</h1>
      <p style={{ color: "var(--text)", margin: 0 }}>Only the sample property exists until the property service is connected.</p>
      <Link href={`/properties/${SAMPLE_PROPERTY_ID}/report`} style={{ color: "var(--blue)" }}>
        Open the sample property →
      </Link>
    </main>
  );
}
