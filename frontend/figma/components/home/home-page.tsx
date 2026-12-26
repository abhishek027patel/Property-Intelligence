import Link from "next/link";
import Brand from "@/components/ui/brand";
import ButtonLink from "@/components/ui/button-link";
import Eyebrow from "@/components/ui/eyebrow";
import Faq from "@/components/home/faq";
import PlanPrice from "@/components/site/plan-price";
import PropertyModel from "@/components/home/property-model";
import PropertySearch from "@/components/home/property-search";
import SmartNav from "@/components/motion/smart-nav";
import WordFill from "@/components/motion/word-fill";
import { STUDIO_URL } from "@/lib/config";
import AccountLink from "@/components/account/account-link";
import {
  INTAKE_PATH,
  capabilities,
  heroProofPoints,
  howItWorks,
  navLinks,
  pricingPlans,
  sampleCosts,
  sampleEvidence,
  samplePassportEvents,
  sampleReport,
  trustPrinciples,
} from "@/lib/content/home";

function SampleTag() {
  return <span className="sample-tag">Sample data</span>;
}

/** Approved homepage (Figma, SSOT Phase 2). Layout and copy are frozen; demo figures are labelled sample data. */
export default function HomePage() {
  return (
    <div className="home">
      <SmartNav className="home-nav" label="Main">
        <Brand />
        <div>
          {navLinks.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </div>
        <AccountLink />
        <Link className="nav-cta" href={INTAKE_PATH}>
          Check a property <i aria-hidden="true">→</i>
        </Link>
      </SmartNav>

      <main>
        <section className="home-hero">
          <div className="home-grid" />
          <div className="home-hero__copy">
            <Eyebrow>Property intelligence / India</Eyebrow>
            <h1 className="line-reveal">
              <span>
                <span>Know the property</span>
              </span>
              <span>
                <span>before you commit.</span>
              </span>
            </h1>
            <p>
              Independent, evidence-backed intelligence that helps you understand condition, documents, costs, risks and
              possibilities before making one of the biggest decisions of your life.
            </p>
            <div>
              <ButtonLink href={INTAKE_PATH}>Get a Property Health Report</ButtonLink>
              <a href="#platform">
                Explore Property Intelligence <i aria-hidden="true">→</i>
              </a>
            </div>
            <footer>
              {heroProofPoints.map((point) => (
                <span key={point.value}>
                  <strong>{point.value}</strong>
                  {point.label}
                </span>
              ))}
            </footer>
          </div>
          <div className="home-hero__model">
            <PropertyModel active />
          </div>
        </section>

        <section className="home-intake" aria-labelledby="home-intake-title">
          <div>
            <Eyebrow>Start with a property</Eyebrow>
            <h2 id="home-intake-title">What property are you considering?</h2>
          </div>
          <PropertySearch />
          <p>An address is enough to begin. Add documents or an inspection later.</p>
        </section>

        <section className="home-statement">
          <span>01 / PURPOSE</span>
          <WordFill
            lines={[{ text: "Real estate shows you the property." }, { text: "We show you what it means.", muted: true }]}
          />
          <p>
            Not another listing portal. An independent intelligence layer for the property itself—before, during and long
            after purchase.
          </p>
        </section>

        <section className="home-section" id="platform">
          <header>
            <Eyebrow>Property intelligence</Eyebrow>
            <h2>
              One property.
              <br />
              <b>Every signal connected.</b>
            </h2>
            <p>Condition, evidence, documents and costs become one coherent decision system.</p>
          </header>
          <div className="capability-grid">
            {capabilities.map((item, index) => (
              <article key={item.title}>
                <span>0{index + 1}</span>
                <strong>{item.marker}</strong>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
                <i aria-hidden="true">Explore →</i>
              </article>
            ))}
          </div>
        </section>

        <section className="home-section home-how" id="how-it-works">
          <div className="how-stage">
            <header>
              <Eyebrow>How it works</Eyebrow>
              <h2>
                Clarity in
                <br />
                four movements.
              </h2>
            </header>
            <div className="how-steps">
              {howItWorks.map((item) => (
                <article key={item.step}>
                  <span>{item.step}</span>
                  <div className="home-diagram" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </article>
              ))}
            </div>
            <a className="next-arrow" href="#report">
              Next: the report <i aria-hidden="true">↓</i>
            </a>
          </div>
        </section>

        <section className="home-section home-report" id="report">
          <header>
            <Eyebrow>Property Health Report</Eyebrow>
            <h2>
              A report built
              <br />
              <b>for a decision.</b>
            </h2>
            <p>
              Not a checklist. A clear, evidence-backed view of what matters, what it may cost, what was not assessed and
              what you should do next.
            </p>
            <SampleTag />
          </header>
          <div className="report-demo">
            <div className="report-score">
              <span>ASSESSMENT COVERAGE</span>
              <strong>{sampleReport.coverage}</strong>
              <small>{sampleReport.coverageNote}</small>
            </div>
            <div>
              <span>EXECUTIVE ASSESSMENT / 01</span>
              <h3>{sampleReport.heading}</h3>
              <p>{sampleReport.summary}</p>
              {sampleReport.findings.map((finding) => (
                <div className="report-finding" key={finding.title}>
                  <i aria-hidden="true" />
                  <b>{finding.severity}</b>
                  <span>{finding.title}</span>
                  <strong>{finding.cost}</strong>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="home-section home-evidence">
          <header>
            <Eyebrow>Evidence system</Eyebrow>
            <h2>
              Every conclusion
              <br />
              <b>has a source.</b>
            </h2>
            <SampleTag />
          </header>
          <div className="evidence-demo">
            <div className="evidence-scan" aria-hidden="true">
              <span />
              <i>EV-042 / NORTH WALL</i>
              <b>
                28.4%<small>MOISTURE</small>
              </b>
            </div>
            <div>
              {sampleEvidence.map((item) => (
                <p key={item.id}>
                  <code>{item.id}</code>
                  <strong>{item.title}</strong>
                  <span>{item.status}</span>
                </p>
              ))}
            </div>
          </div>
        </section>

        <section className="home-section home-cost">
          <header>
            <Eyebrow>Cost and ownership intelligence</Eyebrow>
            <h2>
              The price is not
              <br />
              <b>the cost.</b>
            </h2>
            <p>See repairs, stamp duty and registration, expected upkeep and a risk reserve before the property becomes yours.</p>
            <SampleTag />
          </header>
          <div className="cost-demo">
            <div>
              <span>ESTIMATED REMEDIATION</span>
              <strong>{sampleCosts.remediation}</strong>
              <p>{sampleCosts.remediationNote}</p>
            </div>
            <div>
              {sampleCosts.lines.map((line) => (
                <p key={line.label}>
                  <span>{line.label}</span>
                  <i aria-hidden="true">
                    <b style={{ width: line.share }} />
                  </i>
                  <strong>{line.value}</strong>
                </p>
              ))}
            </div>
            <aside>
              <span>5-YEAR OWNERSHIP OUTLOOK</span>
              <strong>{sampleCosts.fiveYear}</strong>
              <p>{sampleCosts.fiveYearNote}</p>
            </aside>
          </div>
        </section>

        <section className="home-section home-negotiation">
          <header>
            <Eyebrow>Negotiation intelligence</Eyebrow>
            <h2>
              Turn findings into
              <br />
              <b>clear discussion points.</b>
            </h2>
            <SampleTag />
          </header>
          <div>
            <aside>
              <span>INDICATIVE DISCUSSION RANGE</span>
              <strong>₹2.5–3.5L</strong>
              <small>Decision support · not a valuation</small>
            </aside>
            <article>
              <Eyebrow>Buyer brief</Eyebrow>
              <h3>Request remediation before close or discuss an adjustment.</h3>
              <p>Evidence supports two specific conditions with repair ranges and a limited disruption allowance.</p>
              <button type="button" disabled>
                Negotiation brief — coming soon
              </button>
            </article>
          </div>
        </section>

        <section className="home-section home-passport" id="passport">
          <header>
            <Eyebrow>Property Passport</Eyebrow>
            <h2>
              A permanent memory
              <br />
              <b>for the property.</b>
            </h2>
            <p>The intelligence becomes the foundation for ownership, maintenance, transformation and eventual transfer.</p>
            <SampleTag />
          </header>
          <div className="passport-demo">
            <div>
              <header>
                <span>PI</span>
                <i>RECORD ACTIVE</i>
              </header>
              <section>
                <small>PROPERTY PASSPORT</small>
                <h3>PI-BLR-00421</h3>
                <p>Sample apartment · Bengaluru</p>
              </section>
              <footer>
                <span>
                  <small>Created</small>12 JUN 2025
                </span>
                <span>
                  <small>Evidence</small>142 ITEMS
                </span>
                <span>
                  <small>Owner</small>SAMPLE
                </span>
              </footer>
            </div>
            <aside>
              {samplePassportEvents.map((event, index) => (
                <p key={`${event.year}-${event.title}`} className={index === samplePassportEvents.length - 1 ? "future" : ""}>
                  <span>{event.year}</span>
                  <i aria-hidden="true" />
                  <strong>{event.title}</strong>
                </p>
              ))}
            </aside>
          </div>
        </section>

        <section className="home-section home-ai">
          <header>
            <Eyebrow>AI intelligence</Eyebrow>
            <h2>
              Intelligence that
              <br />
              <b>shows its work.</b>
            </h2>
            <SampleTag />
          </header>
          <div>
            <div className="ai-symbol" aria-hidden="true">
              {Array.from({ length: 8 }, (_, index) => (
                <i key={index} />
              ))}
            </div>
            <article>
              <span>AI SYNTHESIS / MEDIUM CONFIDENCE · NEEDS CONFIRMATION</span>
              <h3>Three observations may share one underlying cause.</h3>
              <p>
                Moisture evidence, exterior sealant fatigue and a monsoon-timed complaint suggest possible facade ingress.
                Confirm with a controlled water test before repair.
              </p>
              <footer>
                <span>
                  <strong>03</strong>Evidence items
                </span>
                <span>
                  <strong>02</strong>Document sources
                </span>
                <span>
                  <strong>01</strong>Recommended test
                </span>
              </footer>
            </article>
          </div>
        </section>

        <section className="home-audiences">
          <article>
            <Eyebrow>For buyers</Eyebrow>
            <h2>
              Make the decision
              <br />
              with your eyes open.
            </h2>
            <p>Know the risks, true costs and discussion points before you commit.</p>
            <ButtonLink href={INTAKE_PATH}>Intelligence for buyers</ButtonLink>
          </article>
          <article>
            <Eyebrow>For sellers</Eyebrow>
            <h2>
              Turn transparency
              <br />
              into confidence.
            </h2>
            <p>Build an evidence-backed record and resolve uncertainty early.</p>
            <Link className="text-cta" href={`${INTAKE_PATH}?intent=sell`}>
              Intelligence for sellers →
            </Link>
          </article>
        </section>

        <section className="home-section home-trust" id="trust">
          <header>
            <Eyebrow>Built for trust</Eyebrow>
            <h2>
              Independent by design.
              <br />
              <b>Evidence by default.</b>
            </h2>
          </header>
          <div>
            {trustPrinciples.map((item, index) => (
              <article key={item.title}>
                <span>0{index + 1}</span>
                <i aria-hidden="true" />
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="home-section home-pricing" id="pricing">
          <header>
            <Eyebrow>Simple pricing</Eyebrow>
            <h2>
              Choose the depth
              <br />
              your decision needs.
            </h2>
            <p>Introductory prices, including taxes. The price for your property&apos;s city is shown before you book.</p>
          </header>
          <div>
            {pricingPlans.map((plan, index) => {
              const featured = "featured" in plan && plan.featured;
              return (
                <article className={featured ? "featured" : ""} key={plan.title}>
                  {featured && <em>MOST COMPLETE</em>}
                  <span>PROPERTY / 0{index + 1}</span>
                  <h3>{plan.title}</h3>
                  <p>{plan.text}</p>
                  <strong><PlanPrice product={plan.title} fallback={plan.price} /></strong>
                  {plan.cta && <ButtonLink href={INTAKE_PATH}>{plan.cta}</ButtonLink>}
                </article>
              );
            })}
          </div>
        </section>

        <section className="home-section home-faq">
          <header>
            <Eyebrow>Questions / Answers</Eyebrow>
            <h2>
              Understand
              <br />
              <b>before you begin.</b>
            </h2>
          </header>
          <Faq />
        </section>

        <section className="home-final">
          <div className="home-grid" />
          <Eyebrow>Start with the property</Eyebrow>
          <h2>
            Know more.
            <br />
            <b>Risk less.</b>
          </h2>
          <p>Bring your next property into focus before you make the decision.</p>
          <ButtonLink href={INTAKE_PATH}>Get a Property Health Report</ButtonLink>
        </section>
      </main>

      <footer className="home-footer">
        <div>
          <Brand />
          <h3>
            Know the property
            <br />
            before you commit.
          </h3>
        </div>
        <nav aria-label="Platform">
          <span>Platform</span>
          <a href="#platform">Property Intelligence</a>
          <a href="#report">Health Report</a>
          <a href="#passport">Passport</a>
          <a href="#pricing">Pricing</a>
          {STUDIO_URL && <a href={STUDIO_URL}>Design Studio</a>}
        </nav>
        <nav aria-label="Company">
          <span>Company</span>
          <a href="#how-it-works">Methodology</a>
          <a href="#trust">Trust principles</a>
        </nav>
        <small>© {new Date().getFullYear()} Property Intelligence Platform</small>
      </footer>
    </div>
  );
}
