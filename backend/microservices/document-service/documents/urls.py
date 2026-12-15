from django.urls import path

from . import support_views, views

urlpatterns = [
    path("v1/properties/<str:property_id>/documents", views.property_documents),
    path("v1/properties/<str:property_id>/documents/uploads", views.upload),
    path("v1/documents/<str:document_id>/complete", views.complete),
    path("v1/documents/<str:document_id>/content", views.content),
    path("v1/admin/documents", views.queue),
    path("v1/admin/documents/<str:document_id>/status", views.change_status),
]

urlpatterns += [
    path("v1/me/cases", support_views.my_cases),
    path("v1/me/cases/<str:case_id>", support_views.my_case),
    path("v1/me/cases/<str:case_id>/messages", support_views.my_message),
    path("v1/admin/cases", support_views.cases),
    path("v1/admin/cases/<str:case_id>", support_views.case_detail),
    path("v1/admin/cases/<str:case_id>/messages", support_views.staff_message),
    path("v1/admin/cases/<str:case_id>/status", support_views.case_status),
    path("v1/admin/cases/<str:case_id>/stage", support_views.case_stage),
    path("v1/admin/cases/<str:case_id>/outcome", support_views.case_outcome),
]
