"""Grounding rules for property answers (SSOT 10, 111): answers may only cite records that were supplied."""
import re

RECORD_ID = re.compile(r"\b(?:F|DOC|EV|AI)-[A-Z0-9-]{2,}\b")

SYSTEM_PROMPT = (
    "You answer questions about one property using only the records provided. "
    "Cite record ids (F-…, DOC-…, EV-…) for every claim. If the records do not answer the question, say so. "
    "Never certify structural safety, title, legal ownership, insurance or loan eligibility. "
    "Give costs as ranges. Say when professional review is required."
)
PROMPT_VERSION = "assistant-v0.1"


def build_context(records: list[dict], question: str, limit: int = 40) -> str:
    """Send a small, relevant context (SSOT 27): records whose text shares words with the question first."""
    words = {w for w in re.findall(r"[a-z]{4,}", question.lower())}

    def score(r: dict) -> int:
        return len(words & set(re.findall(r"[a-z]{4,}", f"{r.get('title', '')} {r.get('text', '')}".lower())))

    ranked = sorted(records, key=score, reverse=True)[:limit]
    return "\n".join(f"{r['id']}: {r.get('title', '')} — {r.get('text', '')}" for r in ranked)


def valid_citations(answer_text: str, records: list[dict]) -> tuple[list[str], list[str]]:
    """Split cited ids into ones that exist in the supplied records and ones that were invented."""
    known = {r["id"] for r in records}
    cited = list(dict.fromkeys(RECORD_ID.findall(answer_text)))
    return [c for c in cited if c in known], [c for c in cited if c not in known]
