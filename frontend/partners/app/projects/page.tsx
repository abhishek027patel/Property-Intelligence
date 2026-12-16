"use client";

import Link from "next/link";
import Chip from "@/components/chip";
import Registered from "@/components/registered";
import Shell from "@/components/shell";
import { useApi } from "@/lib/api";
import { formatDate, inr, projectStatusLabel } from "@/lib/format";
import { SAMPLE_PROJECTS } from "@/lib/sample";
import type { ProjectView } from "@/lib/types";

function Projects() {
  const projects = useApi<ProjectView[]>("/v1/partner/projects", SAMPLE_PROJECTS);
  if (projects.loading) return <p className="pp-muted" role="status">Loading projects…</p>;
  if (projects.error) return <p className="pp-alert" role="alert">{projects.error.message}</p>;
  const rows = projects.data ?? [];
  return rows.length ? (
    <ul className="pp-list">
      {rows.map((p) => {
        const [label, tone] = projectStatusLabel[p.status];
        return (
          <li key={p.id}>
            <Link className="pp-row" href={`/projects/${p.id}`}>
              <div>
                <h3>{p.title}</h3>
                <p className="pp-small">
                  {p.customerContact.name} · agreed price {inr(p.contractInr)}
                </p>
              </div>
              <Chip label={label} tone={tone} />
              <div className="pp-meta">
                <span>Started {formatDate(p.createdAt)}</span>
                <span>
                  {p.milestones.filter((m) => m.status !== "PLANNED").length} of {p.milestones.length} milestones done
                </span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  ) : (
    <p className="pp-empty">No projects yet. A project starts when a customer chooses your quote.</p>
  );
}

export default function ProjectsPage() {
  return (
    <Shell>
      <Registered>
        {() => (
          <>
            <p className="pp-kicker">Projects</p>
            <h1 className="pp-title">Your projects</h1>
            <p className="pp-lede">Work customers chose you for: milestones, invoices, completion photos and the warranty.</p>
            <div className="pp-section">
              <Projects />
            </div>
          </>
        )}
      </Registered>
    </Shell>
  );
}
