from django.urls import path

from . import partner_views

urlpatterns = [
    path("v1/partner/me", partner_views.partner_me),
    path("v1/partner/me/documents", partner_views.partner_papers),
    path("v1/partner/files", partner_views.partner_upload),
    path("v1/partner/files/<str:file_id>/complete", partner_views.partner_upload_complete),
    path("v1/partner/leads", partner_views.partner_leads),
    path("v1/partner/leads/<str:request_id>", partner_views.partner_lead),
    path("v1/partner/leads/<str:request_id>/evidence/<str:evidence_id>/content", partner_views.partner_lead_photo),
    path("v1/partner/leads/<str:request_id>/quotes", partner_views.partner_send_quote),
    path("v1/partner/quotes/<str:quote_id>/withdraw", partner_views.partner_withdraw_quote),
    path("v1/partner/projects", partner_views.partner_projects),
    path("v1/partner/projects/<str:project_id>", partner_views.partner_project),
    path("v1/partner/projects/<str:project_id>/actions", partner_views.partner_project_action),
    path("v1/partner-files/<str:file_id>/content", partner_views.partner_file_content),
]

urlpatterns += [
    path("v1/properties/<str:property_id>/quote-requests", partner_views.customer_quote_requests),
    path("v1/designs/<str:design_id>/quote-requests", partner_views.customer_design_requests),
    path("v1/quote-requests/<str:request_id>/accept", partner_views.customer_accept_quote),
    path("v1/quote-requests/<str:request_id>/close", partner_views.customer_close_request),
    path("v1/me/projects", partner_views.customer_projects),
    path("v1/projects/<str:project_id>", partner_views.customer_project),
    path("v1/projects/<str:project_id>/actions", partner_views.customer_project_action),
]

urlpatterns += [
    path("v1/admin/vendors", partner_views.staff_vendors),
    path("v1/admin/vendors/<str:vendor_id>", partner_views.staff_vendor),
    path("v1/admin/vendors/<str:vendor_id>/decisions", partner_views.staff_vendor_decision),
    path("v1/admin/quote-requests", partner_views.staff_quote_requests),
    path("v1/admin/properties/<str:property_id>/quote-requests", partner_views.staff_start_request),
    path("v1/admin/vendor-projects", partner_views.staff_projects),
    path("v1/admin/vendor-projects/<str:project_id>/actions", partner_views.staff_project_action),
]
