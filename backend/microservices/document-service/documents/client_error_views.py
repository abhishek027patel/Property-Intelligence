"""Browser error reports from the web apps, as in the monolith's client-errors-module.ts. Before sign-in; the gateway's
limit per address applies. The apps remove personal details before sending; this checks the shape again and writes one
JSON line per report."""
import json
import logging
import re

from rest_framework.decorators import api_view
from rest_framework.response import Response

log = logging.getLogger("document-service.client-errors")


def _text(value, most: int) -> bool:
    return isinstance(value, str) and len(value) <= most


def report_of(body) -> dict | None:
    """The report with only the fields we know, or None when it is not one."""
    if not isinstance(body, dict):
        return None
    app, kind, digest, path = (body.get(k) for k in ("app", "kind", "digest", "path"))
    good = (app in ("figma", "v0", "workforce", "partners", "studio") and kind in ("render", "global", "unhandled")
            and _text(body.get("name"), 80) and _text(body.get("message"), 300)
            and "digest" in body and (digest is None or (isinstance(digest, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", digest)))
            and _text(path, 200) and re.fullmatch(r"/[^?#]*", path))
    return {"app": app, "kind": kind, "name": body["name"], "message": body["message"], "digest": digest, "path": path} if good else None


@api_view(["POST"])
def client_errors(request):
    report = report_of(request.data)
    if report is None:
        return Response(status=204)
    line = json.dumps({"level": "error", "msg": "client error", "correlationId": request.headers.get("X-Correlation-Id"), **report})
    # One report is always one line, so nobody can forge another. JSON writes line breaks as \\n already; this makes sure.
    log.error("%s", line.replace("\r", "").replace("\n", ""))
    return Response(status=202)
