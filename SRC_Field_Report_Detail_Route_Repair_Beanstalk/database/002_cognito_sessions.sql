-- Create the shared persistent Cognito session storage used by the integrated application.
BEGIN;

CREATE TABLE IF NOT EXISTS srca.cognito_sessions (
    token_hash text PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('login', 'staff')),
    data jsonb NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS cognito_sessions_expiration_idx
    ON srca.cognito_sessions (expires_at);

GRANT SELECT, INSERT, DELETE ON srca.cognito_sessions TO srca_app;

COMMIT;
