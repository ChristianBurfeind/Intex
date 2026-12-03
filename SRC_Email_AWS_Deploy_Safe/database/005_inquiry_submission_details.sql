-- Inquiry detail migration. Existing statements and values are preserved.
-- Run as the existing SRCA schema owner before deploying Batch 2.
-- Keep the original form snapshot separate from staff corrections. NULL on
-- older inquiries means the exact submitted identity was never recorded.
BEGIN;

ALTER TABLE srca.inquiries
    ADD COLUMN IF NOT EXISTS submitted_details jsonb,
    ADD COLUMN IF NOT EXISTS contact_details jsonb,
    ADD COLUMN IF NOT EXISTS owner_name text,
    ADD COLUMN IF NOT EXISTS edit_revision integer NOT NULL DEFAULT 0;

-- The existing application role needs only these additional CRM capabilities.
-- No new roles, credentials, public grants, or networking changes.
GRANT SELECT ON srca.inquiries, srca.inquiry_contacts,
    srca.organization_contacts TO srca_app;
GRANT INSERT (submitted_details) ON srca.inquiries TO srca_app;
GRANT UPDATE (contact_details, owner_name, edit_revision, email,
    inquiry_type_code, organization_key, giving_range, university, program,
    message, assigned_staff_ref, assigned_at) ON srca.inquiries TO srca_app;
GRANT SELECT, INSERT, DELETE ON srca.inquiry_pillars,
    srca.inquiry_support_types TO srca_app;
GRANT SELECT, INSERT ON srca.inquiry_status_events, srca.inquiry_notes
    TO srca_app;
GRANT INSERT ON srca.audit_events TO srca_app;

COMMIT;
