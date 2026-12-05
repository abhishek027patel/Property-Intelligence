-- SAMPLE data (fictional), same jobs as the frontend operations console.
insert into jobs (id, property_id, property_title, city, customer_name, product, price_inr, payment, status, requested_at, scheduled_at, inspector_id, customer_notes, qa, audit) values
('JOB-2045', 'PI-IND-2026-000212', '2 BHK Apartment', 'Indore', 'Sample Buyer 1', 'Inspection + Report', 14900, 'PENDING', 'REQUESTED', '2026-01-20T11:20:00+05:30', null, null, 'Token payment due in 5 days.', '[]', '[]'),
('JOB-2044', 'PI-IND-2026-000209', 'Independent home', 'Indore', 'Sample Buyer 2', 'Inspection + Report', 14900, 'PAID', 'REQUESTED', '2026-01-19T16:05:00+05:30', null, null, 'Seller available on weekends only.', '[]', '[]'),
('JOB-2041', 'PI-IND-2026-000184', '3 BHK Apartment', 'Indore', 'Sample Buyer 4', 'Inspection + Report', 14900, 'PAID', 'SUBMITTED', '2026-01-12T09:30:00+05:30', '2026-01-18T10:00:00+05:30', 'INS-01', 'Buyer is worried about monsoon seepage.',
 '[{"findingId":"F-014","title":"Possible moisture intrusion","severity":"MEDIUM","evidenceCount":6,"decision":"PENDING","note":""},
   {"findingId":"F-009","title":"Distribution board labelling incomplete","severity":"MEDIUM","evidenceCount":3,"decision":"PENDING","note":""},
   {"findingId":"F-021","title":"Balcony sealant deterioration","severity":"LOW","evidenceCount":4,"decision":"PENDING","note":""}]', '[]');
