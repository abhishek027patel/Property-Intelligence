from django.urls import path

from . import views

urlpatterns = [
    path("v1/properties/<str:property_id>/documents", views.property_documents),
    path("v1/properties/<str:property_id>/documents/missing", views.missing_documents),
    path("v1/documents/<str:document_id>/status", views.change_status),
]
