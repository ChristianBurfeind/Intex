BEGIN;

GRANT SELECT ON srca.staff_accounts TO srca_app;
GRANT INSERT (staff_ref, auth_subject, email, first_name, last_name, role_code,
    account_status, field_app_access) ON srca.staff_accounts TO srca_app;
GRANT UPDATE (first_name, last_name, role_code, account_status, field_app_access)
    ON srca.staff_accounts TO srca_app;
GRANT INSERT ON srca.audit_events TO srca_app;

COMMIT;
