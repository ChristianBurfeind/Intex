-- Report revision migration. Existing statements and values are preserved.
-- Apply after 005 as the existing SR&C schema owner. Preserve all records.
BEGIN;

-- Version 1 was the accepted baseline before this migration. Some manually
-- seeded/legacy reports have no version JSON; they remain readable in SQL.
ALTER TABLE srca.field_entries
    ADD COLUMN IF NOT EXISTS current_version_no integer NOT NULL DEFAULT 1
    CHECK (current_version_no > 0);
ALTER TABLE srca.entry_reviews
    ADD COLUMN IF NOT EXISTS version_no integer CHECK (version_no > 0);

-- Historical reviews all applied to version 1 before this feature existed.
UPDATE srca.entry_reviews r SET version_no = 1
WHERE r.version_no IS NULL AND EXISTS (
    SELECT 1 FROM srca.entry_versions v
    WHERE v.entry_ref = r.entry_ref AND v.version_no = 1
);

-- Link each recorded review to the exact immutable version. NULL is retained
-- only for historical records that have no version JSON.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
        WHERE conname = 'entry_reviews_report_version_fk'
          AND conrelid = 'srca.entry_reviews'::regclass) THEN
        ALTER TABLE srca.entry_reviews
            ADD CONSTRAINT entry_reviews_report_version_fk
            FOREIGN KEY (entry_ref, version_no)
            REFERENCES srca.entry_versions (entry_ref, version_no);
    END IF;
END;
$$;

-- Keep the shared impact view consistent with the public application: only
-- the current, specifically approved version may contribute to impact.
CREATE OR REPLACE VIEW srca.public_impact_view AS
SELECT e.work_ref, sum(c.people_served) AS reported_people_served,
       max(e.visit_date) AS as_of_date
FROM srca.field_entries e
JOIN srca.people_counts c USING (entry_ref)
JOIN LATERAL (
    SELECT review_status, reviewer_ref, reviewed_at, version_no
    FROM srca.entry_reviews r
    WHERE r.entry_ref = e.entry_ref ORDER BY review_no DESC LIMIT 1
) r ON r.review_status = 'approved'
    AND r.reviewer_ref IS NOT NULL AND r.reviewed_at IS NOT NULL
    AND (r.version_no = e.current_version_no OR (
        r.version_no IS NULL AND NOT EXISTS (
            SELECT 1 FROM srca.entry_versions v
            WHERE v.entry_ref = e.entry_ref AND v.version_no = e.current_version_no
        )
    ))
GROUP BY e.work_ref;

-- Narrow grants to the existing application role. No new AWS roles or secrets.
GRANT SELECT ON srca.field_entries, srca.entry_versions, srca.entry_reviews,
    srca.sync_conflicts, srca.field_sync_status, srca.people_counts,
    srca.business_measurements, srca.media_assets, srca.asset_consents,
    srca.media_uploads, srca.staff_accounts, srca.work_items, srca.businesses,
    srca.pillars TO srca_app;
GRANT UPDATE (current_version_no, work_ref, entry_type, visit_date,
    latitude, longitude, note) ON srca.field_entries TO srca_app;
GRANT INSERT ON srca.entry_versions, srca.entry_reviews, srca.sync_conflicts,
    srca.people_counts, srca.business_measurements, srca.media_assets,
    srca.asset_consents, srca.media_uploads, srca.audit_events TO srca_app;
GRANT UPDATE (people_served) ON srca.people_counts TO srca_app;
GRANT UPDATE (reporting_month, employees, hours_worked, monthly_revenue,
    currency) ON srca.business_measurements TO srca_app;
GRANT DELETE ON srca.business_measurements TO srca_app;
GRANT UPDATE (resolved_version_no, resolved_at) ON srca.sync_conflicts TO srca_app;
GRANT UPDATE (publication_status) ON srca.media_assets TO srca_app;
COMMIT;
