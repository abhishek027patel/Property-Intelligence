"""Errors as RFC 9457 problems, with the same fields and words as the monolith's (http/problem.ts, http/middleware.ts)."""
from rest_framework.exceptions import ParseError
from rest_framework.response import Response
from rest_framework.views import exception_handler

PROBLEMS = "https://docs.property-intelligence.local/problems/"


def problem(status: int, code: str, title: str, detail: str | None = None, errors: list[dict] | None = None, request=None) -> Response:
    body = {"type": PROBLEMS + code, "title": title, "status": status, "detail": detail or title}
    correlation = request.headers.get("X-Correlation-Id") if request is not None else None
    if correlation:
        body["correlationId"] = correlation
    if errors:
        body["errors"] = errors
    return Response(body, status=status, content_type="application/problem+json")


def field_errors(errors, path: str = "") -> list[dict]:
    """A serializer's errors, one entry per field: offers.0.value, as the monolith names them."""
    if isinstance(errors, dict):
        return [e for k, v in errors.items() for e in field_errors(v, path if k == "non_field_errors" else f"{path}.{k}" if path else str(k))]
    found = []
    for i, e in enumerate(errors):
        found += field_errors(e, f"{path}.{i}") if isinstance(e, dict | list) else [{"field": path, "code": getattr(e, "code", "invalid"), "message": str(e)}]
    return found


def problem_exception_handler(exc, context):
    """What Django REST framework refuses itself: a body that is not JSON, a method that is not there."""
    response = exception_handler(exc, context)
    if response is None:
        return None
    request = context.get("request")
    if isinstance(exc, ParseError):
        return problem(400, "invalid-json", "Body is not valid JSON", request=request)
    detail = response.data.get("detail") if isinstance(response.data, dict) else None
    return problem(response.status_code, "not-found" if response.status_code in (404, 405) else "invalid-body", str(getattr(exc, "default_detail", "Error")),
                   str(detail) if detail else None, request=request)
