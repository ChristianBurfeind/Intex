-- Field reporting schema or development data. Existing statements and values are preserved.
-- Additive migration; run once using a schema owner, not the runtime account.
CREATE TABLE IF NOT EXISTS srca.field_app_sessions (
 token_hash text PRIMARY KEY,
 staff_ref text NOT NULL REFERENCES srca.staff_accounts(staff_ref) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
