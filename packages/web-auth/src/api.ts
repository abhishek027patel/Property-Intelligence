import { retryKeys } from "@pi/domain/retry-keys";

/** JSON API client for the web apps: Idempotency-Key on writes, RFC 9457 problems as ApiError. */

export class ApiError extends Error {
  readonly status: number;
  readonly problems: string[];
  /** The kind of problem, such as "file-refused". */
  readonly code: string | null;
  constructor(status: number, message: string, problems: string[], code: string | null = null) {
    super(message);
    this.status = status;
    this.problems = problems;
    this.code = code;
  }
}

type Problem = { type?: string; title?: string; detail?: string; errors?: { message: string }[] };
type Init = { method?: string; body?: unknown; /** Sent as it is, with its own type, instead of `body`. */ file?: Blob; headers?: Record<string, string>; as?: "json" | "blob" };
export type ApiCall = <T>(path: string, init?: Init) => Promise<{ data: T; etag: string | null; /** More rows follow: pass it as `cursor`. */ next?: string | null }>;

const keys = retryKeys(() => crypto.randomUUID());

export function createApiClient(config: { baseUrl: string | null; authHeaders: () => Promise<Record<string, string>> }): ApiCall {
  return async function api<T>(path: string, init: Init = {}) {
    if (!config.baseUrl) throw new ApiError(0, "The API is not configured.", []);
    const method = init.method ?? "GET";
    const headers: Record<string, string> = { accept: init.as === "blob" ? "*/*" : "application/json", ...init.headers };
    if (init.body !== undefined) headers["content-type"] = "application/json";
    if (init.file) headers["content-type"] = init.file.type;
    // A file's content is not looked at, so each one sent is a new request.
    const request = (method === "POST" || method === "PUT") && !headers["idempotency-key"] ? JSON.stringify([method, path, init.headers ?? null, init.file ? crypto.randomUUID() : (init.body ?? null)]) : null;
    if (request) headers["idempotency-key"] = keys.keyFor(request);
    Object.assign(headers, await config.authHeaders());
    let res: Response;
    try {
      res = await fetch(`${config.baseUrl}${path}`, { method, headers, body: init.file ?? (init.body === undefined ? undefined : JSON.stringify(init.body)) });
    } catch {
      throw new ApiError(0, "Cannot reach the service. Check your connection.", []);
    }
    if (request) keys.answered(request, res.status);
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok) {
      const problem: Problem = type.includes("json") ? ((await res.json()) as Problem) : {};
      throw new ApiError(res.status, problem.detail ?? problem.title ?? `Request failed (${res.status})`, problem.errors?.map((e) => e.message) ?? [], problem.type?.split("/").pop() ?? null);
    }
    // "blob" for protected files (evidence photos) shown through object URLs.
    const data = (init.as === "blob" ? await res.blob() : type.includes("json") ? await res.json() : await res.text()) as T;
    return { data, etag: res.headers.get("etag"), next: res.headers.get("x-next-cursor") };
  };
}

/** Every row of a staff list, page by page. A list that stops at its first page hides work without saying so. */
export async function everyPage<T>(api: ApiCall, path: string): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  do {
    const query: string = `${path.includes("?") ? "&" : "?"}limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const page: { data: T[]; next?: string | null } = await api<T[]>(path + query);
    rows.push(...page.data);
    cursor = page.next ?? null;
  } while (cursor);
  return rows;
}
