from django.urls import path

from . import views

urlpatterns = [
    path("v1/properties/<str:property_id>/documents", views.property_documents),
    path("v1/properties/<str:property_id>/documents/uploads", views.upload),
    path("v1/documents/<str:document_id>/complete", views.complete),
    path("v1/documents/<str:document_id>/content", views.content),
    path("v1/admin/documents", views.queue),
    path("v1/admin/documents/<str:document_id>/status", views.change_status),
]
