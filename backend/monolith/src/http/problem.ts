/** RFC 9457 problem details (SSOT 100: one error format). */

export type FieldError = { field: string; code: string; message: string };

export type Problem = {
  type: string;
  title: string;
  status: number;
  detail?: string;
  correlationId?: string;
  errors?: FieldError[];
};

export class ProblemError extends Error {
  readonly status: number;
  readonly title: string;
  readonly code: string;
  readonly errors: FieldError[] | undefined;

  constructor(status: number, code: string, title: string, detail?: string, errors?: FieldError[]) {
    super(detail ?? title);
    this.status = status;
    this.code = code;
    this.title = title;
    this.errors = errors;
  }

  toProblem(correlationId?: string): Problem {
    return {
      type: `https://docs.property-intelligence.local/problems/${this.code}`,
      title: this.title,
      status: this.status,
      detail: this.message,
      ...(correlationId ? { correlationId } : {}),
      ...(this.errors ? { errors: this.errors } : {}),
    };
  }
}

export const notFound = (what: string) => new ProblemError(404, "not-found", "Not found", `${what} was not found.`);
export const conflict = (detail: string) => new ProblemError(409, "conflict", "Not allowed in the current state", detail);
export const notConfigured = (what: string) =>
  new ProblemError(503, "not-configured", `${what} is not configured`, `${what} has no provider configured yet. See backend/monolith/README.md.`);
