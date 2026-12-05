import type { SystemAssessment } from "@/lib/domain/property";

/**
 * Replaces the prototype's single "82 / 100" health score with assessment coverage:
 * how many systems were fully assessed. A score would merge condition, coverage and confidence (SSOT 10).
 */
export default function CoverageRing({ systems }: { systems: SystemAssessment[] }) {
  const assessed = systems.filter((s) => s.coverage === "ASSESSED").length;
  const limited = systems.filter((s) => s.coverage === "LIMITED" || s.coverage === "NOT_ACCESSIBLE");
  const notAssessed = systems.filter((s) => s.coverage === "NOT_ASSESSED");
  const share = Math.round((assessed / Math.max(systems.length, 1)) * 100);

  const note =
    limited.length || notAssessed.length
      ? [
          limited.length ? `${limited.map((s) => s.system).join(", ")} limited` : "",
          notAssessed.length ? `${notAssessed.map((s) => s.system).join(", ")} not assessed` : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "All systems assessed";

  return (
    <div className="pi-health-ring">
      <svg viewBox="0 0 240 240" aria-hidden="true">
        <circle cx="120" cy="120" r="104" />
        <circle className="health-value" cx="120" cy="120" r="104" pathLength="100" style={{ strokeDasharray: `${share} 100` }} />
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <line key={index} x1="120" y1="8" x2="120" y2="17" transform={`rotate(${index * 60} 120 120)`} />
        ))}
      </svg>
      <div>
        <strong>
          {assessed}/{systems.length}
        </strong>
        <span>SYSTEMS ASSESSED</span>
        <small>{note}</small>
      </div>
    </div>
  );
}
