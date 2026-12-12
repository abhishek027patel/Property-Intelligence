-- The document as the customer's workspace lists it (DocumentChanged.customerView), so the workspace shows current documents.
alter table document_view add column customer_view jsonb;
