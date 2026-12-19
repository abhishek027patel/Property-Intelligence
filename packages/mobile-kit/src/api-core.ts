/** An API error with the server's own explanation (RFC 9457 problem details, SSOT 100). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  constructor(status: number, message: string, code: string | null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Problem = { title?: unknown; detail?: unknown; type?: unknown };

/** Turns a failed response into a message a person can act on. */
export function apiError(status: number, body: unknown): ApiError {
  const p = (body && typeof body === "object" ? body : {}) as Problem;
  const code = typeof p.type === "string" ? (p.type.split("/").pop() ?? null) : null;
  const text = typeof p.detail === "string" && p.detail ? p.detail : typeof p.title === "string" && p.title ? p.title : null;
  if (text) return new ApiError(status, text, code);
  if (status === 401) return new ApiError(status, "Your sign-in has expired. Sign in again.", code);
  if (status === 403) return new ApiError(status, "This account cannot do that.", code);
  if (status === 404) return new ApiError(status, "Not found, or not assigned to you.", code);
  if (status >= 500) return new ApiError(status, "The server had a problem. Try again in a moment.", code);
  return new ApiError(status, `Request failed (${status}).`, code);
}

/** A network failure (no connection, timeout): the app keeps working offline and tries again later. */
export const offlineError = () => new ApiError(0, "No connection. Check the network and try again.", "offline");

/** Removes trailing slashes without a regular expression (linear on any input). */
export function trimTrailingSlashes(v: string): string {
  let end = v.length;
  while (end > 0 && v[end - 1] === "/") end--;
  return v.slice(0, end);
}

export const joinUrl = (base: string, path: string) => `${trimTrailingSlashes(base)}${path.startsWith("/") ? path : `/${path}`}`;
