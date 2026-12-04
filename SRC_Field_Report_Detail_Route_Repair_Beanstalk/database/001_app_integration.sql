-- Apply with the schema owner to the existing SR&C database.
-- This migration preserves the existing schema and data.
BEGIN;

CREATE TABLE IF NOT EXISTS srca.public_submission_receipts (
    submission_ref text PRIMARY KEY,
    received_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS srca.team_report_access (
    token_hash text PRIMARY KEY,
    application_ref text NOT NULL REFERENCES srca.awards (application_ref),
    expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS srca.field_app_sessions (
    token_hash text PRIMARY KEY,
    staff_ref text NOT NULL REFERENCES srca.staff_accounts (staff_ref) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

COMMIT;
