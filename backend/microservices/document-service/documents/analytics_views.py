"""Management analytics (SSOT 107, 140.5 W3), the same API as the monolith. Computed on request from each owner's
data: property-service (when properties were added), inspection-service (jobs and payments, no contact details) and
the support cases here. The other services answer /internal/analytics directly (one level, in parallel)."""
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import analytics_rules as rules
from . import peers
from .actor import Actor
from .models import SupportCase
from .privacy_views import peer_error
from .support_views import require
from .views import handled


@api_view(["GET"])
@handled
def admin_analytics(request, actor: Actor):
    require(actor, "analytics.view")
    start, end = rules.iso_param(request.query_params.get("from")), rules.iso_param(request.query_params.get("to"))
    try:
        parts = peers.gather_from(("property", "inspection"), "GET", "/internal/analytics")
    except (peers.NotConfigured, peers.PeerError) as e:
        raise peer_error(e) from e
    result = rules.analytics({
        "propertiesCreatedAt": parts["property"]["propertiesCreatedAt"],
        "jobs": parts["inspection"]["jobs"],
        "payments": parts["inspection"]["payments"],
        "cases": [c.body for c in SupportCase.objects.all()],
        "from": start, "to": end,
    })
    return Response({"from": start, "to": end, **result})
