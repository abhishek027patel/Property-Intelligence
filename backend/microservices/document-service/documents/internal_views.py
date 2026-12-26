"""What other services may ask here, under /internal. No gateway passes these on; INTERNAL_TOKEN is the second lock."""
import hmac
import os

from partners.models import QuoteRequest
from partners.rules import request_status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import CostItem
from .problems import problem
from .support_views import now


def internal_only(view):
    def wrapper(request, *args, **kwargs):
        expected = os.environ.get("INTERNAL_TOKEN", "")
        if not expected:
            return problem(503, "not-configured", "INTERNAL_TOKEN is not configured", request=request)
        if not hmac.compare_digest(expected.encode(), request.headers.get("X-Internal-Token", "").encode()):
            return problem(403, "forbidden", "Internal calls only", request=request)
        return view(request, *args, **kwargs)

    wrapper.__name__ = view.__name__
    return wrapper


@api_view(["GET"])
@internal_only
def cost_items(request):
    """The whole cost library, for the Design Studio's estimates: its rules choose the rate."""
    return Response({"items": [row.body for row in CostItem.objects.order_by("id")]})


@api_view(["GET"])
@internal_only
def open_quotes(request, design_id: str):
    """Whether makers are still quoting on a design: it cannot be deleted meanwhile."""
    at = now()
    return Response({"open": any(request_status(r.body, at) == "OPEN" for r in QuoteRequest.objects.filter(design_id=design_id))})
