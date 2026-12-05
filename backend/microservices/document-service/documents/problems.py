from rest_framework.views import exception_handler


def problem_exception_handler(exc, context):
    """Return RFC 9457 problem details for every DRF error."""
    response = exception_handler(exc, context)
    if response is None:
        return None
    detail = response.data
    body = {"type": "about:blank", "title": getattr(exc, "default_detail", "Error"), "status": response.status_code}
    if isinstance(detail, dict) and "detail" in detail:
        body["detail"] = str(detail["detail"])
    elif detail:
        body["errors"] = detail
    response.data = body
    response["Content-Type"] = "application/problem+json"
    return response
