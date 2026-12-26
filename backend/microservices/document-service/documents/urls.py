from django.urls import path

from . import (
    ai_views,
    analytics_views,
    client_error_views,
    cost_views,
    internal_views,
    privacy_views,
    settings_views,
    support_views,
    views,
)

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

urlpatterns += [
    path("v1/me/privacy", privacy_views.my_privacy),
    path("v1/me/consents", privacy_views.my_consents),
    path("v1/me/data-export", privacy_views.my_data_export),
    path("v1/me/deletion-request", privacy_views.my_deletion_request),
    path("v1/me/deletion-request/cancel", privacy_views.my_deletion_cancel),
    path("v1/admin/privacy/requests", privacy_views.requests_list),
    path("v1/admin/privacy/requests/<str:request_id>", privacy_views.request_detail),
    path("v1/admin/privacy/requests/<str:request_id>/complete", privacy_views.request_complete),
    path("v1/admin/privacy/requests/<str:request_id>/sign-in-removed", privacy_views.sign_in_removed),
    path("v1/partner/me/privacy", privacy_views.vendor_privacy),
    path("v1/partner/me/data-export", privacy_views.vendor_data_export),
    path("v1/partner/me/deletion-request", privacy_views.vendor_deletion_request),
    path("v1/partner/me/deletion-request/cancel", privacy_views.vendor_deletion_cancel),
]

urlpatterns += [
    path("v1/products", settings_views.products),
    path("v1/site", settings_views.site),
    path("v1/admin/settings", settings_views.admin_settings),
    path("v1/admin/integrations", settings_views.admin_integrations),
]

urlpatterns += [path("v1/admin/analytics", analytics_views.admin_analytics)]

urlpatterns += [
    path("v1/admin/cost-library", cost_views.items),
    path("v1/admin/cost-library/<str:item_id>", cost_views.item),
    path("v1/client-errors", client_error_views.client_errors),
]

urlpatterns += [path("v1/admin/documents/<str:document_id>/ai-review", ai_views.ai_review)]

urlpatterns += [
    path("internal/cost-items", internal_views.cost_items),
    path("internal/designs/<str:design_id>/open-quotes", internal_views.open_quotes),
    path("internal/messages/lead", internal_views.message_lead),
    path("internal/messages/quote", internal_views.message_quote),
    path("internal/messages/project", internal_views.message_project),
    path("internal/accounts/owners", internal_views.account_owners),
    path("internal/accounts/holds", internal_views.account_holds),
    path("internal/vendors", internal_views.vendor_people),
    path("internal/vendors/dormant", internal_views.vendor_dormant),
    path("internal/deletions/prepare", internal_views.deletion_prepare),
    path("internal/deletions/carry-out", internal_views.deletion_carry_out),
    path("internal/deletions/sign-ins-left", internal_views.sign_ins_left),
    path("internal/deletions/sign-in-removed", internal_views.deletion_sign_in_removed),
]
