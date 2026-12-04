-- Field reporting schema or development data. Existing statements and values are preserved.
-- Run after srca_schema.sql. All demo names, records and contacts are fictional.
-- Lookup rows and demo rows use stable keys. Re-running preserves existing rows.
BEGIN;
SET LOCAL search_path TO srca, pg_catalog;

INSERT INTO staff_roles (role_code, description) VALUES
    ('admin', 'Manage staff and system settings'),
    ('editor', 'Review field reports and publish content'),
    ('viewer', 'View staff content')
ON CONFLICT DO NOTHING;

INSERT INTO pillars (pillar_code, name, goal) VALUES
    ('education', 'Education', 'Improve access to education'),
    ('basic_needs', 'Basic human needs', 'Improve access to clean water and shelter'),
    ('jobs', 'Job creation', 'Build job experience through local businesses')
ON CONFLICT DO NOTHING;

INSERT INTO inquiry_types (inquiry_type_code, label) VALUES
    ('donor', 'Individual donor'), ('funder', 'Institutional funder'),
    ('university', 'University'), ('business', 'Business'),
    ('volunteer', 'Volunteer or mentor'), ('other', 'Other')
ON CONFLICT DO NOTHING;

INSERT INTO support_types (support_type_code, label) VALUES
    ('funding', 'Funding'), ('student_projects', 'Student projects'),
    ('mentoring', 'Mentoring'), ('expertise', 'Expertise'), ('in_kind', 'In-kind')
ON CONFLICT DO NOTHING;

-- Demo identities are placeholders and do not create application sign-in credentials.
INSERT INTO staff_accounts
    (staff_ref, auth_subject, email, first_name, last_name, role_code, account_status, field_app_access)
VALUES
    ('DEMO-LANI', 'demo:lani', 'lani@example.org', 'Lani', 'Taro', 'viewer', 'inactive', true),
    ('DEMO-JAMIE', 'demo:jamie', 'jamie@example.org', 'Jamie', 'Reed', 'editor', 'inactive', false)
ON CONFLICT DO NOTHING;

INSERT INTO organization_profile (profile_key, organization_name, founded_year, mission)
VALUES ('srca', 'Solomon Rise & Care', 2025,
        'Help families access education, basic needs and jobs.')
ON CONFLICT DO NOTHING;

INSERT INTO work_items (work_ref, pillar_code, name, description, status, start_date, location_label)
VALUES
    ('WASH-01', 'basic_needs', 'Example water station', 'Install and maintain a water station',
     'active', '2026-10-01', 'Malaita'),
    ('BIZ-01', 'jobs', 'Example poultry pilot', 'Raise poultry for local markets', 'pilot',
     '2026-10-15', 'Honiara')
ON CONFLICT DO NOTHING;

INSERT INTO businesses (work_ref, operating_cost_note)
VALUES ('BIZ-01', 'Progress reviewed monthly')
ON CONFLICT DO NOTHING;

INSERT INTO planned_visits (visit_ref, assigned_staff_ref, work_ref, planned_date, visit_status)
VALUES ('VIS-01', 'DEMO-LANI', 'WASH-01', '2026-11-28', 'completed')
ON CONFLICT DO NOTHING;

INSERT INTO visit_tasks (visit_ref, task_no, task_description, completed_at) VALUES
    ('VIS-01', 1, 'Inspect tank', '2026-11-28 09:10:00+11'),
    ('VIS-01', 2, 'Count people served', '2026-11-28 09:25:00+11'),
    ('VIS-01', 3, 'Record consent', '2026-11-28 09:35:00+11')
ON CONFLICT DO NOTHING;

INSERT INTO field_entries
    (entry_ref, client_submission_uuid, visit_ref, work_ref, recorded_by,
     entry_type, visit_date, latitude, longitude, note, device_saved_at, server_received_at)
VALUES
    ('FR-01', '7b56b81b-f9d9-4901-8a63-36ff1600f4ec', 'VIS-01', 'WASH-01', 'DEMO-LANI',
     'people_served', '2026-11-28', -8.95, 160.9, 'Tank and taps inspected',
     '2026-11-28 09:40:00+11', '2026-11-30 02:00:00+00'),
    ('FR-02', 'e709d75e-3d7f-499e-af94-d9f48c391391', 'VIS-01', 'WASH-01', 'DEMO-LANI',
     'story', '2026-11-28', -8.95, 160.9, 'Story draft',
     '2026-11-28 09:50:00+11', '2026-11-30 02:01:00+00'),
    ('FR-03', 'cf7d9b23-fcab-4783-a8e7-002405c1e949', NULL, 'BIZ-01', 'DEMO-LANI',
     'business_metrics', '2026-11-30', -9.43, 159.95, 'Monthly business summary',
     '2026-11-30 09:00:00+11', '2026-11-30 09:05:00+11')
ON CONFLICT DO NOTHING;

INSERT INTO people_counts (entry_ref, people_served) VALUES ('FR-01', 18)
ON CONFLICT DO NOTHING;

INSERT INTO business_measurements (entry_ref, reporting_month, employees, hours_worked,
     monthly_revenue, currency)
VALUES ('FR-03', '2026-11-01', 4, 120, 1800, 'SBD')
ON CONFLICT DO NOTHING;

INSERT INTO entry_reviews (entry_ref, review_no, review_status, reviewer_ref, reviewed_at, review_note)
VALUES
    ('FR-01', 1, 'approved', 'DEMO-JAMIE', '2026-11-30 21:00:00+00', 'Verified visit totals'),
    ('FR-02', 1, 'pending', NULL, NULL, NULL),
    ('FR-03', 1, 'approved', 'DEMO-JAMIE', '2026-11-30 21:10:00+00', 'Verified monthly numbers')
ON CONFLICT DO NOTHING;

INSERT INTO public_locations (work_ref, public_latitude, public_longitude, approved_by, approved_at)
VALUES ('WASH-01', -8.95, 160.9, 'DEMO-JAMIE', '2026-11-30 21:00:00+00')
ON CONFLICT DO NOTHING;

INSERT INTO media_assets (asset_ref, entry_ref, asset_type, story_body, publication_status)
VALUES ('ST-01', 'FR-02', 'story', 'The team checked the water tank and taps during a follow-up visit.', 'draft')
ON CONFLICT DO NOTHING;

INSERT INTO asset_consents (asset_ref, consent_no, person_label, consent_giver, giver_role, consent_at)
VALUES ('ST-01', 1, 'Demo participant', 'Demo participant', 'self', '2026-11-28 09:30:00+11')
ON CONFLICT DO NOTHING;

INSERT INTO contacts (email, first_name, last_name, country, state_or_province) VALUES
    ('emily@example.org', 'Emily', 'Jones', 'US', 'UT'),
    ('jordan@example.org', 'Jordan', 'Lee', 'US', 'UT')
ON CONFLICT DO NOTHING;

INSERT INTO inquiries (inquiry_ref, email, inquiry_type_code, assigned_staff_ref, giving_range,
                       message, newsletter_opt_in, consent_to_contact, source_page, submitted_at)
VALUES ('INQ-01', 'emily@example.org', 'donor', 'DEMO-JAMIE', 'USD 100-249',
        'How can I support the water station?', false, true, '/our-work/water', '2026-11-30 23:15:00+00')
ON CONFLICT DO NOTHING;

INSERT INTO inquiry_pillars (inquiry_ref, pillar_code)
VALUES ('INQ-01', 'basic_needs'), ('INQ-01', 'education')
ON CONFLICT DO NOTHING;

INSERT INTO inquiry_support_types (inquiry_ref, support_type_code)
VALUES ('INQ-01', 'funding'), ('INQ-01', 'mentoring')
ON CONFLICT DO NOTHING;

INSERT INTO inquiry_status_events (inquiry_ref, event_no, status, occurred_at)
VALUES ('INQ-01', 1, 'new', '2026-11-30 23:15:00+00')
ON CONFLICT DO NOTHING;

INSERT INTO opportunities (opportunity_ref, pillar_code, title, description, eligibility,
                            deadline, status, funding_cap, currency, contact_email)
VALUES ('OP-01', 'basic_needs', 'Water station follow-up toolkit', 'Build an offline inspection toolkit',
        'University student teams', '2027-01-15 17:00:00+00', 'open', 1500, 'USD', 'projects@example.org')
ON CONFLICT DO NOTHING;

INSERT INTO opportunity_deliverables (opportunity_ref, deliverable_no, description)
VALUES ('OP-01', 1, 'Prototype'), ('OP-01', 2, 'Field test report')
ON CONFLICT DO NOTHING;

INSERT INTO applications (application_ref, opportunity_ref, lead_email, team_name, university,
                          program, proposal, proposed_start, proposed_end, requested_funding,
                          currency, contact_consent, submitted_at, status)
VALUES ('APP-01', 'OP-01', 'jordan@example.org', 'Clean Water Lab', 'BYU', 'Information Systems',
        'Build an offline inspection checklist', '2027-02-01', '2027-04-01',
        1200, 'USD', true, '2027-01-10 19:00:00+00', 'approved')
ON CONFLICT DO NOTHING;

INSERT INTO application_members (application_ref, member_no, first_name, last_name, email, team_role)
VALUES ('APP-01', 1, 'Jordan', 'Lee', 'jordan@example.org', 'lead'),
       ('APP-01', 2, 'Avery', 'Kim', NULL, 'developer')
ON CONFLICT DO NOTHING;

INSERT INTO rubric_criteria (opportunity_ref, criterion_code, label, max_score)
VALUES ('OP-01', 'feasibility', 'Feasibility', 5), ('OP-01', 'local_fit', 'Local fit', 5)
ON CONFLICT DO NOTHING;

INSERT INTO application_reviews (application_ref, reviewer_ref, submitted_at, recommendation)
VALUES ('APP-01', 'DEMO-JAMIE', '2027-01-20 16:00:00+00', 'approve')
ON CONFLICT DO NOTHING;

INSERT INTO review_scores (application_ref, reviewer_ref, criterion_code, score)
VALUES ('APP-01', 'DEMO-JAMIE', 'feasibility', 4), ('APP-01', 'DEMO-JAMIE', 'local_fit', 5)
ON CONFLICT DO NOTHING;

INSERT INTO awards (application_ref, decided_by, decision_at, amount, currency)
VALUES ('APP-01', 'DEMO-JAMIE', '2027-01-20 17:00:00+00', 1200, 'USD')
ON CONFLICT DO NOTHING;

INSERT INTO milestones (application_ref, milestone_no, title, due_date, planned_amount)
VALUES ('APP-01', 1, 'Prototype', '2027-02-15', 500),
       ('APP-01', 2, 'Pilot report', '2027-04-01', 700)
ON CONFLICT DO NOTHING;

INSERT INTO pages (slug) VALUES ('about') ON CONFLICT DO NOTHING;
INSERT INTO page_revisions (slug, revision_no, title, created_by, created_at, published_by, published_at)
VALUES ('about', 1, 'About SR&C', 'DEMO-JAMIE', '2026-11-29 19:00:00+00',
        'DEMO-JAMIE', '2026-11-29 20:00:00+00')
ON CONFLICT DO NOTHING;
INSERT INTO page_sections (slug, revision_no, section_key, heading, body, display_order)
VALUES ('about', 1, 'history', 'Our history', 'Solomon Rise & Care was founded in 2025.', 1)
ON CONFLICT DO NOTHING;
UPDATE pages SET published_revision_no = 1 WHERE slug = 'about' AND published_revision_no IS NULL;

COMMIT;
