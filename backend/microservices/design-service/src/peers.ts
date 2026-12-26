import type { CostItem } from "../../../monolith/src/domain/cost-library.ts";
import type { RoomDimension } from "../../../monolith/src/domain/inspection.ts";
import type { Finding } from "../../../monolith/src/domain/property.ts";
import { ProblemError } from "../../../monolith/src/http/problem.ts";
import type { DesignProperties, DesignProperty, ReportSource } from "../../../monolith/src/modules/design/design-report-source.ts";
import type { AiRequestLog } from "../../../monolith/src/modules/intelligence/intelligence-module.ts";
import { CircuitBreaker, guardedFetch } from "../../../monolith/src/platform/circuit-breaker.ts";
import type { LlmProvider, LlmRequest, LlmResponse } from "../../../monolith/src/platform/integrations.ts";
import type { AggregateStore, Stored } from "../../../monolith/src/platform/store.ts";

export type PeerName = "property" | "inspection" | "documents" | "ai";
type Ask = (method: "GET" | "POST", path: string, body?: unknown) => Promise<unknown>;

const away = () => new ProblemError(503, "service-unavailable", "This is not available right now", "Another part of the platform did not answer. Try again in a minute.");

/**
 * The other services' /internal addresses, which no gateway passes on; INTERNAL_TOKEN is the second lock. Each has its own
 * circuit breaker. "Not found" is an answer (null); anything else that is not an answer means "away".
 */
export function peers(urls: Partial<Record<PeerName, string>>, token: string, inner: typeof fetch = fetch): Record<PeerName, Ask> {
  const one = (name: PeerName): Ask => {
    const send = guardedFetch(new CircuitBreaker(`${name} service`), inner);
    return async (method, path, body) => {
      const base = urls[name];
      if (!base || !token) throw new ProblemError(503, "not-configured", "This is not set up yet", `SERVICE_URLS needs the ${name} service, and INTERNAL_TOKEN must be set.`);
      let res: Response;
      try {
        res = await send(`${base}${path}`, { method, headers: { "x-internal-token": token, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(name === "ai" ? 65_000 : 10_000), redirect: "error" });
        if (res.status === 404) return null;
        if (res.ok) return await res.json();
      } catch {
        throw away();
      }
      throw away();
    };
  };
  return { property: one("property"), inspection: one("inspection"), documents: one("documents"), ai: one("ai") };
}

const stored = <T extends { id: string }>(data: T): Stored<T> => ({ id: data.id, version: 1, data });
const at = encodeURIComponent;

/** The customer's properties, kept by property-service. */
export const propertySource = (ask: Ask): DesignProperties => ({
  async get(id) {
    const p = (await ask("GET", `/internal/properties/${at(id)}`)) as DesignProperty | null;
    return p && stored(p);
  },
  async find(match, options) {
    if (typeof match.createdBy !== "string") throw new Error("Properties are only asked for by owner");
    const { properties } = (await ask("GET", `/internal/customers/${at(match.createdBy)}/properties`)) as { properties: DesignProperty[] };
    return properties.slice(0, options?.limit ?? 1000).map(stored);
  },
});

/** A delivered report: its findings from property-service, the inspector's room sizes from inspection-service. */
export const reportSource = (property: Ask, inspection: Ask): ReportSource => async (propertyId) => {
  const report = (await property("GET", `/internal/properties/${at(propertyId)}/report`)) as { title: string; location: string; findings: Finding[] } | null;
  if (!report) return null;
  const sizes = (await inspection("GET", `/internal/properties/${at(propertyId)}/rooms`)) as { rooms: RoomDimension[] } | null;
  return { ...report, rooms: sizes?.rooms ?? [] };
};

/** The cost library, kept by document-service. Always today's rates; without them there is no price, never an old one. */
export const rateSource = (ask: Ask): Pick<AggregateStore<CostItem>, "find"> => ({
  async find(_match, options) {
    if (options?.after) return [];
    const { items } = (await ask("GET", "/internal/cost-items")) as { items: CostItem[] };
    return items.map(stored);
  },
});

/** Whether makers are still quoting on a design (vendors are kept by document-service). */
export const openQuotes = (ask: Ask) => async (designId: string): Promise<boolean> => ((await ask("GET", `/internal/designs/${at(designId)}/open-quotes`)) as { open: boolean }).open;

/**
 * The model behind the chat. ai-service alone has the provider and its key, and says whether the feature passed its
 * evaluation for this version of the prompt; it is asked again every minute, and the chat works by its rules meanwhile.
 */
export class RemoteDesignAi implements LlmProvider {
  name = "not-configured";
  ready = false;
  private readonly ask: Ask;
  private readonly promptVersion: string;

  constructor(ask: Ask, promptVersion: string) {
    this.ask = ask;
    this.promptVersion = promptVersion;
  }

  async refresh(): Promise<void> {
    const a = (await this.ask("GET", "/internal/ai/design-change").catch(() => null)) as { promptVersion: string; provider: string } | null;
    this.ready = a?.promptVersion === this.promptVersion && a.provider !== "not-configured";
    this.name = this.ready ? a!.provider : "not-configured";
  }

  /** The system prompt is not sent: ai-service has the same one, made from this code (gen-access.mjs), and checks the version. */
  async complete(request: LlmRequest): Promise<LlmResponse> {
    const answer = await this.ask("POST", "/internal/ai/design-change", { promptVersion: request.promptVersion, message: request.messages.at(-1)?.content ?? "" });
    if (!answer) throw away();
    return answer as LlmResponse;
  }

  /** The use and cost of AI are kept in one place, ai-service. A call that cannot be written down does not spoil the answer. */
  readonly log = async (entry: AiRequestLog): Promise<void> => {
    await this.ask("POST", "/internal/ai/calls", entry).catch(() => console.warn(JSON.stringify({ level: "warn", msg: "AI call not logged", feature: entry.feature, status: entry.status })));
  };
}
