from django.http import JsonResponse
from django.urls import include, path


def health(_request):
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("healthz", health),
    path("", include("documents.urls")),
    path("", include("partners.urls")),
]
