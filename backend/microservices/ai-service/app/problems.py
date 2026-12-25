"""Errors as RFC 9457 problems, with the same fields and words as the monolith's (http/problem.ts, http/middleware.ts).
The copy in ai-service is identical (CI compares)."""
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

PROBLEMS = "https://docs.property-intelligence.local/problems/"


class Problem(Exception):
    def __init__(self, status: int, code: str, title: str, detail: str | None = None, errors: list[dict] | None = None):
        super().__init__(detail or title)
        self.status, self.code, self.title, self.detail, self.errors = status, code, title, detail, errors


def problem(request: Request, status: int, code: str, title: str, detail: str | None = None, errors: list[dict] | None = None) -> JSONResponse:
    body = {"type": PROBLEMS + code, "title": title, "status": status, "detail": detail or title}
    if correlation := request.headers.get("x-correlation-id"):
        body["correlationId"] = correlation
    if errors:
        body["errors"] = errors
    return JSONResponse(body, status_code=status, media_type="application/problem+json")


def not_found(what: str) -> Problem:
    return Problem(404, "not-found", "Not found", f"{what} was not found.")


def forbidden(*permissions: str) -> Problem:
    return Problem(403, "forbidden", "Not allowed for this role", f"Needs {' or '.join(permissions)}.")


def register(app: FastAPI) -> None:
    @app.exception_handler(Problem)
    async def on_problem(request: Request, exc: Problem):
        return problem(request, exc.status, exc.code, exc.title, exc.detail, exc.errors)

    @app.exception_handler(HTTPException)
    async def on_http(request: Request, exc: HTTPException):
        code = {401: "unauthenticated", 403: "forbidden", 404: "not-found"}.get(exc.status_code, "error")
        return problem(request, exc.status_code, code, str(exc.detail))

    @app.exception_handler(RequestValidationError)
    async def on_invalid(request: Request, exc: RequestValidationError):
        issues = exc.errors()
        if any(e["type"] == "json_invalid" for e in issues):
            return problem(request, 400, "invalid-json", "Body is not valid JSON")
        return problem(request, 400, "validation", "Request is not valid", "One or more fields are invalid.",
                       [{"field": ".".join(str(p) for p in e["loc"][1:]), "code": e["type"], "message": e["msg"]} for e in issues])
