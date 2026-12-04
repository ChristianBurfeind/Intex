-- Field reporting schema or development data. Existing statements and values are preserved.
-- ONLY on a disposable local database, never production.
UPDATE srca.staff_accounts SET account_status='active' WHERE staff_ref IN ('DEMO-LANI','DEMO-JAMIE');
