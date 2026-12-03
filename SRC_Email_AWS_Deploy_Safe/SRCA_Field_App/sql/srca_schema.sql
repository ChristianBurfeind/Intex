-- Field reporting schema or development data. Existing statements and values are preserved.
-- SRCA initial migration. Connect to the srca database as the setup owner.
-- Application objects live in the srca schema. Configure the app search path or qualify names.
-- Run once on a fresh environment. A failed migration rolls back.
BEGIN;

CREATE SCHEMA srca;
REVOKE ALL ON SCHEMA srca FROM PUBLIC;
SET LOCAL search_path TO srca, pg_catalog;

CREATE TABLE staff_accounts (
    staff_ref text NOT NULL,
    auth_subject text NOT NULL,
    email text NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    role_code text NOT NULL,
    account_status text NOT NULL,
    field_app_access boolean NOT NULL,
    mfa_enabled boolean,
    last_sign_in_at timestamptz,
    PRIMARY KEY (staff_ref),
    UNIQUE (auth_subject),
    UNIQUE (email)
);

CREATE TABLE organization_profile (
    profile_key text NOT NULL,
    organization_name text NOT NULL,
    founded_year smallint,
    mission text NOT NULL,
    legal_status text,
    history text,
    PRIMARY KEY (profile_key)
);

CREATE TABLE staff_roles (
    role_code text NOT NULL,
    description text,
    PRIMARY KEY (role_code)
);

CREATE TABLE pillars (
    pillar_code text NOT NULL,
    name text NOT NULL,
    goal text NOT NULL,
    PRIMARY KEY (pillar_code),
    UNIQUE (name)
);

CREATE TABLE work_items (
    work_ref text NOT NULL,
    pillar_code text NOT NULL,
    name text NOT NULL,
    description text NOT NULL,
    status text NOT NULL,
    start_date date,
    location_label text,
    PRIMARY KEY (work_ref)
);

CREATE TABLE businesses (
    work_ref text NOT NULL,
    operating_cost_note text,
    PRIMARY KEY (work_ref)
);

CREATE TABLE public_locations (
    work_ref text NOT NULL,
    public_latitude numeric NOT NULL,
    CHECK (public_latitude BETWEEN -90 AND 90),
    public_longitude numeric NOT NULL,
    CHECK (public_longitude BETWEEN -180 AND 180),
    approved_by text NOT NULL,
    approved_at timestamptz NOT NULL,
    PRIMARY KEY (work_ref)
);

CREATE TABLE pages (
    slug text NOT NULL,
    published_revision_no integer,
    PRIMARY KEY (slug)
);

CREATE TABLE page_revisions (
    slug text NOT NULL,
    revision_no integer NOT NULL,
    CHECK (revision_no > 0),
    title text NOT NULL,
    search_description text,
    created_by text NOT NULL,
    created_at timestamptz NOT NULL,
    published_by text,
    published_at timestamptz,
    PRIMARY KEY (slug, revision_no)
);

CREATE TABLE page_sections (
    slug text NOT NULL,
    revision_no integer NOT NULL,
    CHECK (revision_no > 0),
    section_key text NOT NULL,
    heading text,
    body text NOT NULL,
    display_order integer NOT NULL,
    PRIMARY KEY (slug, revision_no, section_key)
);

CREATE TABLE leadership_profiles (
    profile_key text NOT NULL,
    display_name text NOT NULL,
    public_role text NOT NULL,
    biography text,
    display_order integer NOT NULL,
    staff_ref text,
    PRIMARY KEY (profile_key)
);

CREATE TABLE public_partners (
    organization_key text NOT NULL,
    public_summary text,
    website_url text,
    logo_key text,
    display_order integer NOT NULL,
    PRIMARY KEY (organization_key)
);

CREATE TABLE documents (
    document_key text NOT NULL,
    document_title text NOT NULL,
    document_type text NOT NULL,
    period_start date,
    period_end date,
    summary text,
    file_key text NOT NULL,
    published_at timestamptz,
    PRIMARY KEY (document_key),
    CHECK (period_end >= period_start)
);

CREATE TABLE document_links (
    document_key text NOT NULL,
    related_document_key text NOT NULL,
    PRIMARY KEY (document_key, related_document_key)
);

CREATE TABLE support_paths (
    path_key text NOT NULL,
    audience_label text NOT NULL,
    inquiry_type_code text NOT NULL,
    path_copy text,
    PRIMARY KEY (path_key)
);

CREATE TABLE public_contacts (
    staff_ref text NOT NULL,
    public_role text NOT NULL,
    public_email text NOT NULL,
    display_order integer NOT NULL,
    PRIMARY KEY (staff_ref)
);

CREATE TABLE page_featured_assets (
    slug text NOT NULL,
    revision_no integer NOT NULL,
    CHECK (revision_no > 0),
    asset_ref text NOT NULL,
    display_order integer NOT NULL,
    PRIMARY KEY (slug, revision_no, asset_ref)
);

CREATE TABLE organizations (
    organization_key text NOT NULL,
    name text NOT NULL,
    PRIMARY KEY (organization_key)
);

CREATE TABLE contacts (
    email text NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    phone text,
    country text NOT NULL,
    state_or_province text,
    PRIMARY KEY (email)
);

CREATE TABLE organization_contacts (
    organization_key text NOT NULL,
    email text NOT NULL,
    organization_role text,
    PRIMARY KEY (organization_key, email)
);

CREATE TABLE inquiry_types (
    inquiry_type_code text NOT NULL,
    label text NOT NULL,
    PRIMARY KEY (inquiry_type_code)
);

CREATE TABLE support_types (
    support_type_code text NOT NULL,
    label text NOT NULL,
    PRIMARY KEY (support_type_code)
);

CREATE TABLE inquiries (
    inquiry_ref text NOT NULL,
    email text NOT NULL,
    inquiry_type_code text NOT NULL,
    organization_key text,
    assigned_staff_ref text,
    giving_range text,
    university text,
    program text,
    message text NOT NULL,
    newsletter_opt_in boolean NOT NULL,
    consent_to_contact boolean NOT NULL,
    source_page text NOT NULL,
    submitted_at timestamptz NOT NULL,
    assigned_at timestamptz,
    PRIMARY KEY (inquiry_ref),
    CHECK (consent_to_contact)
);

CREATE TABLE inquiry_pillars (
    inquiry_ref text NOT NULL,
    pillar_code text NOT NULL,
    PRIMARY KEY (inquiry_ref, pillar_code)
);

CREATE TABLE inquiry_support_types (
    inquiry_ref text NOT NULL,
    support_type_code text NOT NULL,
    PRIMARY KEY (inquiry_ref, support_type_code)
);

CREATE TABLE inquiry_contacts (
    inquiry_ref text NOT NULL,
    email text NOT NULL,
    PRIMARY KEY (inquiry_ref, email)
);

CREATE TABLE inquiry_notes (
    inquiry_ref text NOT NULL,
    note_no integer NOT NULL,
    CHECK (note_no > 0),
    author text NOT NULL,
    created_at timestamptz NOT NULL,
    note text NOT NULL,
    PRIMARY KEY (inquiry_ref, note_no)
);

CREATE TABLE inquiry_status_events (
    inquiry_ref text NOT NULL,
    event_no integer NOT NULL,
    CHECK (event_no > 0),
    status text NOT NULL,
    changed_by text,
    occurred_at timestamptz NOT NULL,
    PRIMARY KEY (inquiry_ref, event_no)
);

CREATE TABLE inquiry_messages (
    inquiry_ref text NOT NULL,
    message_no integer NOT NULL,
    CHECK (message_no > 0),
    message_type text NOT NULL,
    body text NOT NULL,
    approved_by text,
    sent_at timestamptz,
    delivery_state text,
    PRIMARY KEY (inquiry_ref, message_no)
);

CREATE TABLE inquiry_ai_triage (
    inquiry_ref text NOT NULL,
    run_no integer NOT NULL,
    CHECK (run_no > 0),
    suggested_type text,
    suggested_pillar text,
    suggested_value text,
    spam_flag boolean NOT NULL,
    suggested_owner text,
    override_by text,
    override_at timestamptz,
    override_reason text,
    PRIMARY KEY (inquiry_ref, run_no)
);

CREATE TABLE opportunities (
    opportunity_ref text NOT NULL,
    pillar_code text NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    eligibility text,
    deadline timestamptz NOT NULL,
    status text NOT NULL,
    funding_cap numeric,
    CHECK (funding_cap >= 0),
    currency char(3),
    contact_email text,
    PRIMARY KEY (opportunity_ref),
    CHECK ((funding_cap IS NULL) = (currency IS NULL))
);

CREATE TABLE opportunity_deliverables (
    opportunity_ref text NOT NULL,
    deliverable_no integer NOT NULL,
    CHECK (deliverable_no > 0),
    description text NOT NULL,
    PRIMARY KEY (opportunity_ref, deliverable_no)
);

CREATE TABLE applications (
    application_ref text NOT NULL,
    opportunity_ref text NOT NULL,
    lead_email text NOT NULL,
    team_name text NOT NULL,
    university text NOT NULL,
    program text,
    proposal text NOT NULL,
    proposed_start date,
    proposed_end date,
    requested_funding numeric,
    CHECK (requested_funding >= 0),
    currency char(3),
    contact_consent boolean NOT NULL,
    submitted_at timestamptz NOT NULL,
    status text NOT NULL,
    PRIMARY KEY (application_ref),
    CHECK (contact_consent),
    CHECK (proposed_end >= proposed_start),
    CHECK ((requested_funding IS NULL) = (currency IS NULL))
);

CREATE TABLE application_members (
    application_ref text NOT NULL,
    member_no integer NOT NULL,
    CHECK (member_no > 0),
    first_name text NOT NULL,
    last_name text NOT NULL,
    email text,
    team_role text,
    PRIMARY KEY (application_ref, member_no)
);

CREATE TABLE application_files (
    application_ref text NOT NULL,
    file_no integer NOT NULL,
    CHECK (file_no > 0),
    file_key text NOT NULL,
    file_name text NOT NULL,
    PRIMARY KEY (application_ref, file_no)
);

CREATE TABLE rubric_criteria (
    opportunity_ref text NOT NULL,
    criterion_code text NOT NULL,
    label text NOT NULL,
    max_score integer NOT NULL,
    CHECK (max_score > 0),
    PRIMARY KEY (opportunity_ref, criterion_code)
);

CREATE TABLE application_reviews (
    application_ref text NOT NULL,
    reviewer_ref text NOT NULL,
    submitted_at timestamptz,
    recommendation text,
    review_note text,
    PRIMARY KEY (application_ref, reviewer_ref)
);

CREATE TABLE review_scores (
    application_ref text NOT NULL,
    reviewer_ref text NOT NULL,
    criterion_code text NOT NULL,
    score integer NOT NULL,
    CHECK (score >= 0),
    PRIMARY KEY (application_ref, reviewer_ref, criterion_code)
);

CREATE TABLE awards (
    application_ref text NOT NULL,
    decided_by text NOT NULL,
    decision_at timestamptz NOT NULL,
    amount numeric NOT NULL,
    CHECK (amount >= 0),
    currency char(3) NOT NULL,
    PRIMARY KEY (application_ref)
);

CREATE TABLE milestones (
    application_ref text NOT NULL,
    milestone_no integer NOT NULL,
    CHECK (milestone_no > 0),
    title text NOT NULL,
    due_date date NOT NULL,
    planned_amount numeric NOT NULL,
    CHECK (planned_amount >= 0),
    PRIMARY KEY (application_ref, milestone_no)
);

CREATE TABLE progress_reports (
    application_ref text NOT NULL,
    milestone_no integer NOT NULL,
    CHECK (milestone_no > 0),
    report_no integer NOT NULL,
    CHECK (report_no > 0),
    submitted_at timestamptz NOT NULL,
    summary text NOT NULL,
    file_key text,
    reviewed_by text,
    review_status text NOT NULL,
    PRIMARY KEY (application_ref, milestone_no, report_no)
);

CREATE TABLE disbursements (
    application_ref text NOT NULL,
    milestone_no integer NOT NULL,
    CHECK (milestone_no > 0),
    payment_no integer NOT NULL,
    CHECK (payment_no > 0),
    released_at timestamptz NOT NULL,
    amount numeric NOT NULL,
    CHECK (amount >= 0),
    payment_reference text,
    PRIMARY KEY (application_ref, milestone_no, payment_no)
);

CREATE TABLE field_devices (
    staff_ref text NOT NULL,
    device_ref text NOT NULL,
    last_authenticated_at timestamptz,
    PRIMARY KEY (staff_ref, device_ref)
);

CREATE TABLE planned_visits (
    visit_ref text NOT NULL,
    assigned_staff_ref text NOT NULL,
    work_ref text NOT NULL,
    planned_date date NOT NULL,
    visit_status text NOT NULL,
    PRIMARY KEY (visit_ref),
    UNIQUE (visit_ref, work_ref)
);

CREATE TABLE visit_tasks (
    visit_ref text NOT NULL,
    task_no integer NOT NULL,
    CHECK (task_no > 0),
    task_description text NOT NULL,
    completed_at timestamptz,
    PRIMARY KEY (visit_ref, task_no)
);

CREATE TABLE field_entries (
    entry_ref text NOT NULL,
    client_submission_uuid uuid NOT NULL UNIQUE,
    visit_ref text,
    work_ref text NOT NULL,
    recorded_by text NOT NULL,
    entry_type text NOT NULL,
    visit_date date NOT NULL,
    latitude numeric NOT NULL,
    CHECK (latitude BETWEEN -90 AND 90),
    longitude numeric NOT NULL,
    CHECK (longitude BETWEEN -180 AND 180),
    note text,
    device_saved_at timestamptz NOT NULL,
    server_received_at timestamptz,
    PRIMARY KEY (entry_ref),
    CHECK (client_submission_uuid IS NOT NULL)
);

CREATE TABLE people_counts (
    entry_ref text NOT NULL,
    people_served integer NOT NULL,
    CHECK (people_served >= 0),
    PRIMARY KEY (entry_ref)
);

CREATE TABLE business_measurements (
    entry_ref text NOT NULL,
    reporting_month date NOT NULL,
    employees integer NOT NULL,
    CHECK (employees >= 0),
    hours_worked numeric NOT NULL,
    CHECK (hours_worked >= 0),
    monthly_revenue numeric NOT NULL,
    CHECK (monthly_revenue >= 0),
    currency char(3) NOT NULL,
    PRIMARY KEY (entry_ref)
);

CREATE TABLE entry_reviews (
    entry_ref text NOT NULL,
    review_no integer NOT NULL,
    CHECK (review_no > 0),
    review_status text NOT NULL,
    reviewer_ref text,
    reviewed_at timestamptz,
    review_note text,
    PRIMARY KEY (entry_ref, review_no),
    CHECK (review_status IN ('pending', 'approved', 'rejected')),
    CHECK (review_status = 'pending' OR (reviewer_ref IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE TABLE entry_versions (
    entry_ref text NOT NULL,
    version_no integer NOT NULL,
    CHECK (version_no > 0),
    base_version_no integer,
    author_ref text NOT NULL,
    submitted_at timestamptz NOT NULL,
    version_payload jsonb NOT NULL,
    PRIMARY KEY (entry_ref, version_no),
    CHECK (base_version_no < version_no)
);

CREATE TABLE sync_conflicts (
    entry_ref text NOT NULL,
    conflict_no integer NOT NULL,
    CHECK (conflict_no > 0),
    left_version_no integer NOT NULL,
    right_version_no integer NOT NULL,
    resolved_version_no integer,
    resolved_at timestamptz,
    PRIMARY KEY (entry_ref, conflict_no),
    CHECK (left_version_no <> right_version_no),
    CHECK ((resolved_version_no IS NULL) = (resolved_at IS NULL))
);

CREATE TABLE media_assets (
    asset_ref text NOT NULL,
    entry_ref text,
    asset_type text NOT NULL,
    storage_key text,
    story_body text,
    caption text,
    alt_text text,
    publication_status text NOT NULL,
    PRIMARY KEY (asset_ref),
    CHECK (asset_type IN ('photo', 'story')),
    CHECK ((asset_type = 'photo' AND storage_key IS NOT NULL) OR (asset_type = 'story' AND story_body IS NOT NULL))
);

CREATE TABLE asset_consents (
    asset_ref text NOT NULL,
    consent_no integer NOT NULL,
    CHECK (consent_no > 0),
    person_label text NOT NULL,
    consent_giver text NOT NULL,
    giver_role text NOT NULL,
    consent_at timestamptz NOT NULL,
    withdrawn_at timestamptz,
    PRIMARY KEY (asset_ref, consent_no),
    CHECK (withdrawn_at >= consent_at)
);

CREATE TABLE media_uploads (
    asset_ref text NOT NULL,
    upload_state text NOT NULL,
    bytes_uploaded bigint NOT NULL,
    CHECK (bytes_uploaded >= 0),
    bytes_total bigint NOT NULL,
    CHECK (bytes_total >= 0),
    last_attempt_at timestamptz,
    PRIMARY KEY (asset_ref),
    CHECK (bytes_uploaded <= bytes_total)
);

CREATE TABLE audit_events (
    event_ref text NOT NULL,
    actor_ref text NOT NULL,
    action text NOT NULL,
    target_type text NOT NULL,
    target_ref text NOT NULL,
    occurred_at timestamptz NOT NULL,
    PRIMARY KEY (event_ref)
);

-- Add foreign keys after creating all tables, including the page revision cycle.
ALTER TABLE staff_accounts ADD FOREIGN KEY (role_code) REFERENCES staff_roles (role_code);
ALTER TABLE work_items ADD FOREIGN KEY (pillar_code) REFERENCES pillars (pillar_code);
ALTER TABLE businesses ADD FOREIGN KEY (work_ref) REFERENCES work_items (work_ref);
ALTER TABLE public_locations ADD FOREIGN KEY (work_ref) REFERENCES work_items (work_ref);
ALTER TABLE public_locations ADD FOREIGN KEY (approved_by) REFERENCES staff_accounts (staff_ref);
ALTER TABLE pages ADD FOREIGN KEY (slug, published_revision_no) REFERENCES page_revisions (slug, revision_no);
ALTER TABLE page_revisions ADD FOREIGN KEY (slug) REFERENCES pages (slug);
ALTER TABLE page_revisions ADD FOREIGN KEY (created_by) REFERENCES staff_accounts (staff_ref);
ALTER TABLE page_revisions ADD FOREIGN KEY (published_by) REFERENCES staff_accounts (staff_ref);
ALTER TABLE page_sections ADD FOREIGN KEY (slug, revision_no) REFERENCES page_revisions (slug, revision_no);
ALTER TABLE leadership_profiles ADD FOREIGN KEY (staff_ref) REFERENCES staff_accounts (staff_ref);
ALTER TABLE public_partners ADD FOREIGN KEY (organization_key) REFERENCES organizations (organization_key);
ALTER TABLE document_links ADD FOREIGN KEY (document_key) REFERENCES documents (document_key);
ALTER TABLE document_links ADD FOREIGN KEY (related_document_key) REFERENCES documents (document_key);
ALTER TABLE support_paths ADD FOREIGN KEY (inquiry_type_code) REFERENCES inquiry_types (inquiry_type_code);
ALTER TABLE public_contacts ADD FOREIGN KEY (staff_ref) REFERENCES staff_accounts (staff_ref);
ALTER TABLE page_featured_assets ADD FOREIGN KEY (asset_ref) REFERENCES media_assets (asset_ref);
ALTER TABLE page_featured_assets ADD FOREIGN KEY (slug, revision_no) REFERENCES page_revisions (slug, revision_no);
ALTER TABLE organization_contacts ADD FOREIGN KEY (organization_key) REFERENCES organizations (organization_key);
ALTER TABLE organization_contacts ADD FOREIGN KEY (email) REFERENCES contacts (email);
ALTER TABLE inquiries ADD FOREIGN KEY (email) REFERENCES contacts (email);
ALTER TABLE inquiries ADD FOREIGN KEY (inquiry_type_code) REFERENCES inquiry_types (inquiry_type_code);
ALTER TABLE inquiries ADD FOREIGN KEY (organization_key) REFERENCES organizations (organization_key);
ALTER TABLE inquiries ADD FOREIGN KEY (assigned_staff_ref) REFERENCES staff_accounts (staff_ref);
ALTER TABLE inquiry_pillars ADD FOREIGN KEY (inquiry_ref) REFERENCES inquiries (inquiry_ref);
ALTER TABLE inquiry_pillars ADD FOREIGN KEY (pillar_code) REFERENCES pillars (pillar_code);
ALTER TABLE inquiry_support_types ADD FOREIGN KEY (inquiry_ref) REFERENCES inquiries (inquiry_ref);
ALTER TABLE inquiry_support_types ADD FOREIGN KEY (support_type_code) REFERENCES support_types (support_type_code);
ALTER TABLE inquiry_contacts ADD FOREIGN KEY (inquiry_ref) REFERENCES inquiries (inquiry_ref);
ALTER TABLE inquiry_contacts ADD FOREIGN KEY (email) REFERENCES contacts (email);
ALTER TABLE inquiry_notes ADD FOREIGN KEY (inquiry_ref) REFERENCES inquiries (inquiry_ref);
ALTER TABLE inquiry_notes ADD FOREIGN KEY (author) REFERENCES staff_accounts (staff_ref);
ALTER TABLE inquiry_status_events ADD FOREIGN KEY (inquiry_ref) REFERENCES inquiries (inquiry_ref);
ALTER TABLE inquiry_status_events ADD FOREIGN KEY (changed_by) REFERENCES staff_accounts (staff_ref);
ALTER TABLE inquiry_messages ADD FOREIGN KEY (inquiry_ref) REFERENCES inquiries (inquiry_ref);
ALTER TABLE inquiry_messages ADD FOREIGN KEY (approved_by) REFERENCES staff_accounts (staff_ref);
ALTER TABLE inquiry_ai_triage ADD FOREIGN KEY (inquiry_ref) REFERENCES inquiries (inquiry_ref);
ALTER TABLE inquiry_ai_triage ADD FOREIGN KEY (suggested_type) REFERENCES inquiry_types (inquiry_type_code);
ALTER TABLE inquiry_ai_triage ADD FOREIGN KEY (suggested_pillar) REFERENCES pillars (pillar_code);
ALTER TABLE inquiry_ai_triage ADD FOREIGN KEY (suggested_owner) REFERENCES staff_accounts (staff_ref);
ALTER TABLE inquiry_ai_triage ADD FOREIGN KEY (override_by) REFERENCES staff_accounts (staff_ref);
ALTER TABLE opportunities ADD FOREIGN KEY (pillar_code) REFERENCES pillars (pillar_code);
ALTER TABLE opportunity_deliverables ADD FOREIGN KEY (opportunity_ref) REFERENCES opportunities (opportunity_ref);
ALTER TABLE applications ADD FOREIGN KEY (opportunity_ref) REFERENCES opportunities (opportunity_ref);
ALTER TABLE applications ADD FOREIGN KEY (lead_email) REFERENCES contacts (email);
ALTER TABLE application_members ADD FOREIGN KEY (application_ref) REFERENCES applications (application_ref);
ALTER TABLE application_files ADD FOREIGN KEY (application_ref) REFERENCES applications (application_ref);
ALTER TABLE rubric_criteria ADD FOREIGN KEY (opportunity_ref) REFERENCES opportunities (opportunity_ref);
ALTER TABLE application_reviews ADD FOREIGN KEY (application_ref) REFERENCES applications (application_ref);
ALTER TABLE application_reviews ADD FOREIGN KEY (reviewer_ref) REFERENCES staff_accounts (staff_ref);
ALTER TABLE review_scores ADD FOREIGN KEY (application_ref, reviewer_ref) REFERENCES application_reviews (application_ref, reviewer_ref);
ALTER TABLE awards ADD FOREIGN KEY (application_ref) REFERENCES applications (application_ref);
ALTER TABLE awards ADD FOREIGN KEY (decided_by) REFERENCES staff_accounts (staff_ref);
ALTER TABLE milestones ADD FOREIGN KEY (application_ref) REFERENCES awards (application_ref);
ALTER TABLE progress_reports ADD FOREIGN KEY (reviewed_by) REFERENCES staff_accounts (staff_ref);
ALTER TABLE progress_reports ADD FOREIGN KEY (application_ref, milestone_no) REFERENCES milestones (application_ref, milestone_no);
ALTER TABLE disbursements ADD FOREIGN KEY (application_ref, milestone_no) REFERENCES milestones (application_ref, milestone_no);
ALTER TABLE field_devices ADD FOREIGN KEY (staff_ref) REFERENCES staff_accounts (staff_ref);
ALTER TABLE planned_visits ADD FOREIGN KEY (assigned_staff_ref) REFERENCES staff_accounts (staff_ref);
ALTER TABLE planned_visits ADD FOREIGN KEY (work_ref) REFERENCES work_items (work_ref);
ALTER TABLE visit_tasks ADD FOREIGN KEY (visit_ref) REFERENCES planned_visits (visit_ref);
ALTER TABLE field_entries ADD FOREIGN KEY (visit_ref) REFERENCES planned_visits (visit_ref);
ALTER TABLE field_entries ADD FOREIGN KEY (work_ref) REFERENCES work_items (work_ref);
ALTER TABLE field_entries ADD FOREIGN KEY (recorded_by) REFERENCES staff_accounts (staff_ref);
ALTER TABLE field_entries ADD FOREIGN KEY (visit_ref, work_ref) REFERENCES planned_visits (visit_ref, work_ref);
ALTER TABLE people_counts ADD FOREIGN KEY (entry_ref) REFERENCES field_entries (entry_ref);
ALTER TABLE business_measurements ADD FOREIGN KEY (entry_ref) REFERENCES field_entries (entry_ref);
ALTER TABLE entry_reviews ADD FOREIGN KEY (entry_ref) REFERENCES field_entries (entry_ref);
ALTER TABLE entry_reviews ADD FOREIGN KEY (reviewer_ref) REFERENCES staff_accounts (staff_ref);
ALTER TABLE entry_versions ADD FOREIGN KEY (entry_ref) REFERENCES field_entries (entry_ref);
ALTER TABLE entry_versions ADD FOREIGN KEY (author_ref) REFERENCES staff_accounts (staff_ref);
ALTER TABLE entry_versions ADD FOREIGN KEY (entry_ref, base_version_no) REFERENCES entry_versions (entry_ref, version_no);
ALTER TABLE sync_conflicts ADD FOREIGN KEY (entry_ref) REFERENCES field_entries (entry_ref);
ALTER TABLE sync_conflicts ADD FOREIGN KEY (entry_ref, left_version_no) REFERENCES entry_versions (entry_ref, version_no);
ALTER TABLE sync_conflicts ADD FOREIGN KEY (entry_ref, right_version_no) REFERENCES entry_versions (entry_ref, version_no);
ALTER TABLE sync_conflicts ADD FOREIGN KEY (entry_ref, resolved_version_no) REFERENCES entry_versions (entry_ref, version_no);
ALTER TABLE media_assets ADD FOREIGN KEY (entry_ref) REFERENCES field_entries (entry_ref);
ALTER TABLE asset_consents ADD FOREIGN KEY (asset_ref) REFERENCES media_assets (asset_ref);
ALTER TABLE media_uploads ADD FOREIGN KEY (asset_ref) REFERENCES media_assets (asset_ref);
ALTER TABLE audit_events ADD FOREIGN KEY (actor_ref) REFERENCES staff_accounts (staff_ref);

-- Index referencing columns when the primary key does not already cover them.
CREATE INDEX ON staff_accounts (role_code);
CREATE INDEX ON work_items (pillar_code);
CREATE INDEX ON public_locations (approved_by);
CREATE INDEX ON pages (slug, published_revision_no);
CREATE INDEX ON page_revisions (created_by);
CREATE INDEX ON page_revisions (published_by);
CREATE INDEX ON leadership_profiles (staff_ref);
CREATE INDEX ON document_links (related_document_key);
CREATE INDEX ON support_paths (inquiry_type_code);
CREATE INDEX ON page_featured_assets (asset_ref);
CREATE INDEX ON organization_contacts (email);
CREATE INDEX ON inquiries (email);
CREATE INDEX ON inquiries (inquiry_type_code);
CREATE INDEX ON inquiries (organization_key);
CREATE INDEX ON inquiries (assigned_staff_ref);
CREATE INDEX ON inquiry_pillars (pillar_code);
CREATE INDEX ON inquiry_support_types (support_type_code);
CREATE INDEX ON inquiry_contacts (email);
CREATE INDEX ON inquiry_notes (author);
CREATE INDEX ON inquiry_status_events (changed_by);
CREATE INDEX ON inquiry_messages (approved_by);
CREATE INDEX ON inquiry_ai_triage (suggested_type);
CREATE INDEX ON inquiry_ai_triage (suggested_pillar);
CREATE INDEX ON inquiry_ai_triage (suggested_owner);
CREATE INDEX ON inquiry_ai_triage (override_by);
CREATE INDEX ON opportunities (pillar_code);
CREATE INDEX ON applications (opportunity_ref);
CREATE INDEX ON applications (lead_email);
CREATE INDEX ON application_reviews (reviewer_ref);
CREATE INDEX ON awards (decided_by);
CREATE INDEX ON progress_reports (reviewed_by);
CREATE INDEX ON planned_visits (assigned_staff_ref);
CREATE INDEX ON planned_visits (work_ref);
CREATE INDEX ON field_entries (visit_ref);
CREATE INDEX ON field_entries (work_ref);
CREATE INDEX ON field_entries (recorded_by);
CREATE INDEX ON field_entries (visit_ref, work_ref);
CREATE INDEX ON entry_reviews (reviewer_ref);
CREATE INDEX ON entry_versions (author_ref);
CREATE INDEX ON entry_versions (entry_ref, base_version_no);
CREATE INDEX ON sync_conflicts (entry_ref, left_version_no);
CREATE INDEX ON sync_conflicts (entry_ref, right_version_no);
CREATE INDEX ON sync_conflicts (entry_ref, resolved_version_no);
CREATE INDEX ON media_assets (entry_ref);
CREATE INDEX ON audit_events (actor_ref);

-- Validate the rubric criterion against the application without duplicating
-- the opportunity on the score row.
CREATE FUNCTION validate_review_score() RETURNS trigger
LANGUAGE plpgsql SET search_path TO srca, pg_catalog AS $$
DECLARE
    limit_score integer;
BEGIN
    SELECT r.max_score INTO limit_score
    FROM applications a
    JOIN rubric_criteria r ON r.opportunity_ref = a.opportunity_ref
    WHERE a.application_ref = NEW.application_ref
      AND r.criterion_code = NEW.criterion_code
    FOR SHARE OF a, r;
    IF NOT FOUND OR NEW.score > limit_score THEN
        RAISE EXCEPTION 'Rubric criterion or score does not match the application';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER review_score_check
BEFORE INSERT OR UPDATE ON review_scores
FOR EACH ROW EXECUTE FUNCTION validate_review_score();

-- Once used, an opportunity or criterion's scoring identity must remain stable.
CREATE FUNCTION guard_scored_rubric() RETURNS trigger
LANGUAGE plpgsql SET search_path TO srca, pg_catalog AS $$
BEGIN
    IF TG_TABLE_NAME = 'applications' THEN
        IF EXISTS (SELECT 1 FROM review_scores WHERE application_ref = OLD.application_ref) THEN
            RAISE EXCEPTION 'Cannot change the opportunity of an already scored application';
        END IF;
    ELSE
        IF EXISTS (
            SELECT 1 FROM review_scores s JOIN applications a USING (application_ref)
            WHERE a.opportunity_ref = OLD.opportunity_ref AND s.criterion_code = OLD.criterion_code
        ) THEN
            RAISE EXCEPTION 'Cannot change or delete a rubric criterion already used in a score';
        END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER scored_application_guard
BEFORE UPDATE OF opportunity_ref ON applications
FOR EACH ROW WHEN (OLD.opportunity_ref IS DISTINCT FROM NEW.opportunity_ref)
EXECUTE FUNCTION guard_scored_rubric();

CREATE TRIGGER scored_rubric_guard
BEFORE UPDATE OF opportunity_ref, criterion_code, max_score OR DELETE ON rubric_criteria
FOR EACH ROW EXECUTE FUNCTION guard_scored_rubric();

-- Public totals use the latest decision for each entry. The sum counts reported
-- service instances and may include people served on more than one visit.
CREATE VIEW public_impact_view AS
SELECT e.work_ref, sum(c.people_served) AS reported_people_served,
       max(e.visit_date) AS as_of_date
FROM field_entries e
JOIN people_counts c USING (entry_ref)
JOIN LATERAL (
    SELECT review_status FROM entry_reviews r
    WHERE r.entry_ref = e.entry_ref ORDER BY review_no DESC LIMIT 1
) r ON r.review_status = 'approved'
GROUP BY e.work_ref;

CREATE VIEW inquiry_follow_up_view AS
SELECT i.inquiry_ref, coalesce(s.status, 'new') AS current_status,
       m.first_staff_response_at,
       m.first_staff_response_at IS NULL
           AND coalesce(s.status, 'new') <> 'closed'
           AND current_timestamp >= (
               SELECT day::date + (i.submitted_at AT TIME ZONE 'Pacific/Guadalcanal')::time
               FROM generate_series(
                   (i.submitted_at AT TIME ZONE 'Pacific/Guadalcanal')::date + 1,
                   (i.submitted_at AT TIME ZONE 'Pacific/Guadalcanal')::date + 7,
                   interval '1 day'
               ) day
               WHERE extract(isodow FROM day) BETWEEN 1 AND 5
               ORDER BY day OFFSET 4 LIMIT 1
           ) AT TIME ZONE 'Pacific/Guadalcanal' AS overdue
FROM inquiries i
LEFT JOIN LATERAL (
    SELECT status FROM inquiry_status_events s
    WHERE s.inquiry_ref = i.inquiry_ref ORDER BY event_no DESC LIMIT 1
) s ON true
LEFT JOIN LATERAL (
    SELECT min(sent_at) AS first_staff_response_at FROM inquiry_messages m
    WHERE m.inquiry_ref = i.inquiry_ref AND m.message_type = 'staff_reply'
) m ON true;

-- Offline-only entries live on the device until the server sees them.
CREATE VIEW field_sync_status AS
SELECT e.entry_ref, e.client_submission_uuid,
       CASE WHEN e.server_received_at IS NULL THEN 'awaiting_receipt'
            WHEN EXISTS (
                SELECT 1 FROM sync_conflicts c
                WHERE c.entry_ref = e.entry_ref AND c.resolved_at IS NULL
            ) THEN 'conflict'
            WHEN EXISTS (
                SELECT 1 FROM media_assets a JOIN media_uploads u USING (asset_ref)
                WHERE a.entry_ref = e.entry_ref AND u.upload_state <> 'complete'
            ) THEN 'media_pending'
            ELSE 'synced'
       END AS sync_status
FROM field_entries e;

COMMIT;
