import type { CostIntelligence, CostSource, OwnershipCostItem } from "@pi/domain/property";
import { confidenceLabel, formatInr, formatInrRange, repairsText, sumRanges } from "@pi/domain/trust";
import { formatDate } from "@pi/domain/format";
import type { ReactNode } from "react";
import SectionTitle from "./section-title";

const sourceLabel: Record<CostSource, string> = {
  PLATFORM_ESTIMATE: "Platform estimate",
  VENDOR_QUOTE: "Vendor quote",
  ACCEPTED_QUOTE: "Accepted quote",
  ACTUAL_COST: "Actual cost",
};

function OwnershipGroup({ title, items, startIndex }: { title: string; items: OwnershipCostItem[]; startIndex: number }) {
  return (
    <>
      <h3 className="ownership-heading">{title}</h3>
      <div className="ownership-grid">
        {items.map((item, index) => (
          <article key={item.label} className={item.optional ? "is-optional" : ""}>
            <span>{String(startIndex + index + 1).padStart(2, "0")}</span>
            <p>{item.label}</p>
            <strong>{formatInrRange(item.range)}</strong>
            <small>{item.optional ? `Optional · ${item.basis}` : item.basis}</small>
          </article>
        ))}
      </div>
    </>
  );
}

/** Cost and decision intelligence (SSOT 14–16, Phase 7). Ranges only; every figure says what kind of number it is. */
export default function CostsView({ costs, quotes, decision, isSample = false }: { costs: CostIntelligence; quotes?: ReactNode; decision?: ReactNode; isSample?: boolean }) {
  const repairs = sumRanges(costs.lines.map((l) => l.range));
  const maxLine = Math.max(...costs.lines.map((l) => l.range.max), 1);
  const cashNow = costs.ownership.filter((i) => i.horizon === "CASH_NOW");
  const fiveYear = costs.ownership.filter((i) => i.horizon === "FIVE_YEAR");
  const cashNowTotal = sumRanges(cashNow.filter((i) => !i.optional).map((i) => i.range));
  const fiveYearTotal = sumRanges([cashNowTotal, ...fiveYear.filter((i) => !i.optional).map((i) => i.range)]);
  const { negotiation } = costs;
  // Totals without the price would understate the cost: show them only once the price is known.
  const hasPrice = cashNow.some((i) => i.label.startsWith("Purchase price"));

  return (
    <section className="layer-page">
      <SectionTitle
        index="COSTS AND DECISION"
        title="Understand the range, not a false precision."
        note={`Platform estimates dated ${formatDate(costs.estimateDate)}. Get vendor quotes before you rely on them.`}
      />

      <div className="cost-hero">
        <article>
          <span>REPAIRS FOR OPEN FINDINGS</span>
          <strong>{formatInrRange(repairs)}</strong>
          <p>Platform estimate · {costs.lines.length} findings · excludes concealed conditions</p>
          <div className="range-track" aria-hidden="true">
            <i />
            <b />
          </div>
        </article>
        <div>
          {costs.lines.map((line) => (
            <p key={line.label}>
              <span>
                {line.label}
                <small>
                  {sourceLabel[line.source]} · {line.timing}
                  {line.findingId ? ` · ${line.findingId}` : ""}
                </small>
              </span>
              <i aria-hidden="true">
                <b style={{ width: `${Math.round((line.range.max / maxLine) * 100)}%` }} />
              </i>
              <strong>{formatInrRange(line.range)}</strong>
            </p>
          ))}
        </div>
      </div>

      <div className="cost-source-legend" aria-label="Kinds of cost figures">
        <span>
          <i className="blue" />
          Platform estimate
        </span>
        <span>
          <i className="cyan" />
          Vendor quote — none yet
        </span>
        <span>
          <i className="green" />
          Actual cost — none yet
        </span>
      </div>

      {quotes}

      <SectionTitle index="TOTAL COST OF OWNERSHIP" title="The purchase price is only the start." />
      {hasPrice ? (
        <div className="tco-summary">
          <article>
            <span>CASH REQUIRED NOW</span>
            <strong>{formatInrRange(cashNowTotal)}</strong>
          </article>
          <article>
            <span>EXPECTED OVER 5 YEARS</span>
            <strong>{formatInrRange(fiveYearTotal)}</strong>
          </article>
          {isSample && <span className="sample-tag">Sample figures</span>}
        </div>
      ) : (
        <p className="layer-note">Add your purchase figures below (price, stamp duty, registration, maintenance) to see the cash needed now and the five-year cost.</p>
      )}
      {cashNow.length > 0 && <OwnershipGroup title="Cash required now" items={cashNow} startIndex={0} />}
      {fiveYear.length > 0 && <OwnershipGroup title="Over the next 5 years" items={fiveYear} startIndex={cashNow.length} />}
      <p className="layer-note">Not included: {costs.excluded.join(" · ")}.</p>

      <div className="negotiation-card">
        <div>
          <span>NEGOTIATION · DECISION SUPPORT</span>
          <h2>Evidence supports a measured discussion.</h2>
          <ul className="discussion-points">
            {negotiation.discussionPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
        <dl>
          <div>
            <dt>Asking price</dt>
            <dd>{negotiation.askingPrice === null ? "Not provided" : formatInr(negotiation.askingPrice)}</dd>
          </div>
          <div>
            <dt>Estimated repairs</dt>
            <dd>{repairsText(negotiation.remediation)}</dd>
          </div>
          <div>
            <dt>Comparable evidence</dt>
            <dd>
              {negotiation.comparableCount && negotiation.comparableRange
                ? `${negotiation.comparableCount} sales · ${formatInrRange(negotiation.comparableRange)}`
                : "Not enough data"}
            </dd>
          </div>
          <div>
            <dt>Indicative range</dt>
            <dd>{negotiation.indicativeRange ? formatInrRange(negotiation.indicativeRange) : "Not shown — insufficient evidence"}</dd>
          </div>
          <div>
            <dt>Confidence</dt>
            <dd title={negotiation.confidence.basis}>{confidenceLabel[negotiation.confidence.band]}</dd>
          </div>
        </dl>
      </div>

      {decision}

      <p className="cost-disclaimer">
        Market evidence = observed external data · Platform estimate = modelled range · Professional opinion = attributed
        expert review · Recommendation = suggested next action. The indicative range is not a valuation or appraisal, and
        none of this is financial advice.
      </p>
    </section>
  );
}
