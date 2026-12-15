"use client";

import { useSite } from "@/lib/site";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useEvidenceDrawer } from "@/components/workspace/evidence-context";
import type { AnswerState, AssistantAnswer } from "@pi/domain/property";
import { confidenceLabel } from "@pi/domain/trust";
import SectionTitle from "./section-title";

const stateLabel: Record<AnswerState, string> = {
  GROUNDED: "Grounded in property records",
  PARTIAL_EVIDENCE: "Partial evidence",
  INSUFFICIENT_DATA: "Not enough data",
  REVIEW_REQUIRED: "Professional review required",
};

function notConnectedAnswer(question: string): AssistantAnswer {
  return {
    question,
    state: "INSUFFICIENT_DATA",
    headline: "I can't answer free-form questions yet.",
    body: "The assistant is not connected to an AI model in this version. Try one of the suggested questions — those show sample answers built from this property's records.",
    citations: [],
    confidence: { band: "LOW", basis: "No model connected" },
    needsProfessionalReview: false,
  };
}

/**
 * Contextual property assistant (SSOT Phase 10) — mocked. Answers come only from this property's records,
 * always show citations, confidence and review status, and admit when they cannot answer.
 */
export default function AssistantView({ propertyId, answers }: { propertyId: string; answers: AssistantAnswer[] }) {
  const [current, setCurrent] = useState<AssistantAnswer | null>(answers[0] ?? null);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState("");
  const timer = useRef<number | undefined>(undefined);
  const { openFinding } = useEvidenceDrawer();
  // Admin · Site can switch the assistant off; the prepared answers above stay readable.
  const assistantOn = useSite()?.features.assistant ?? true;

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const ask = (question: string) => {
    const match = answers.find((a) => a.question.toLowerCase() === question.trim().toLowerCase());
    setLoading(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setCurrent(match ?? notConnectedAnswer(question.trim()));
      setLoading(false);
    }, 500);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (input.trim()) {
      ask(input);
      setInput("");
    }
  };

  return (
    <section className="layer-page ai-page">
      <SectionTitle
        index={`PROPERTY ASSISTANT / ${propertyId}`}
        title="Ask this property."
        note="Answers use only this property's evidence, documents, costs and history. Sample answers — no AI model is connected yet."
      />

      <div className="ai-conversation" aria-live="polite">
        {current && (
          <>
            <div className="ai-question">
              <span>YOU</span>
              <p>{current.question}</p>
            </div>
            <div className={`ai-answer${loading ? " is-loading" : ""}`}>
              <header>
                <div className="ai-mark">PI</div>
                <span>
                  PROPERTY ASSISTANT <i>{loading ? "READING PROPERTY RECORDS" : stateLabel[current.state].toUpperCase()}</i>
                </span>
              </header>
              {loading ? (
                <div className="ai-stream" aria-label="Answering">
                  <i />
                  <i />
                  <i />
                </div>
              ) : (
                <>
                  <h2>{current.headline}</h2>
                  <p>{current.body}</p>
                  {current.citations.length > 0 && (
                    <div className="ai-citations">
                      {current.citations.map((citation) =>
                        citation.findingId ? (
                          <button type="button" key={citation.id} onClick={() => openFinding(citation.findingId as string)}>
                            <span>{citation.id}</span>
                            <strong>{citation.label}</strong>
                            <i>Evidence →</i>
                          </button>
                        ) : (
                          <div className="ai-citation-static" key={citation.id}>
                            <span>{citation.id}</span>
                            <strong>{citation.label}</strong>
                          </div>
                        ),
                      )}
                    </div>
                  )}
                  <footer>
                    <span title={current.confidence.basis}>
                      {confidenceLabel[current.confidence.band]} · {current.confidence.basis}
                      {current.needsProfessionalReview ? " · needs professional review" : ""}
                    </span>
                    <button type="button" disabled>
                      Report a wrong answer — soon
                    </button>
                  </footer>
                </>
              )}
            </div>
          </>
        )}
      </div>

      <div className="ai-suggestions">
        <span>SUGGESTED QUESTIONS</span>
        {answers.map((answer) => (
          <button type="button" key={answer.question} onClick={() => ask(answer.question)}>
            {answer.question}
            <i aria-hidden="true">→</i>
          </button>
        ))}
      </div>

      {!assistantOn && <p className="ai-input" role="status">The assistant is not available right now.</p>}
      {assistantOn && <form className="ai-input" onSubmit={submit}>
        <input
          aria-label="Ask about this property"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask a question about this property…"
          maxLength={500}
        />
        <button type="submit">Ask →</button>
      </form>}
    </section>
  );
}
