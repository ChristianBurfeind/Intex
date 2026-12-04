-- Public-site local schema or development data. Existing statements and values are preserved.
-- Public-site slice of the team ERD. Run on an empty database, or compare with
-- the team's authoritative DDL before adding missing tables to a shared database.
CREATE TABLE IF NOT EXISTS staff_roles (role_code text PRIMARY KEY, description text);
CREATE TABLE IF NOT EXISTS staff_accounts (staff_ref text PRIMARY KEY, auth_subject text NOT NULL UNIQUE,
     email text NOT NULL UNIQUE, first_name text NOT NULL, last_name text NOT NULL, role_code text NOT NULL REFERENCES staff_roles,
     account_status text NOT NULL, field_app_access boolean NOT NULL DEFAULT false, mfa_enabled boolean,
     last_sign_in_at timestamptz);
CREATE TABLE IF NOT EXISTS organization_profile (profile_key text PRIMARY KEY, organization_name text NOT NULL,
     founded_year smallint, mission text NOT NULL, legal_status text, history text);
CREATE TABLE IF NOT EXISTS pillars (pillar_code text PRIMARY KEY, name text NOT NULL, goal text NOT NULL);
CREATE TABLE IF NOT EXISTS work_items (work_ref text PRIMARY KEY, pillar_code text NOT NULL REFERENCES pillars,
     name text NOT NULL, description text NOT NULL, status text NOT NULL, start_date date,
     location_label text);
CREATE TABLE IF NOT EXISTS businesses (work_ref text PRIMARY KEY REFERENCES work_items,
     operating_cost_note text);
CREATE TABLE IF NOT EXISTS public_locations (work_ref text PRIMARY KEY REFERENCES work_items,
     public_latitude numeric NOT NULL CHECK(public_latitude BETWEEN -90 AND 90), public_longitude numeric NOT NULL CHECK(public_longitude BETWEEN -180 AND 180),
     approved_by text NOT NULL REFERENCES staff_accounts, approved_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS leadership_profiles (profile_key text PRIMARY KEY, display_name text NOT NULL,
     public_role text NOT NULL, biography text, display_order integer NOT NULL, staff_ref text REFERENCES staff_accounts);
CREATE TABLE IF NOT EXISTS organizations (organization_key text PRIMARY KEY, name text NOT NULL);
CREATE TABLE IF NOT EXISTS public_partners (organization_key text PRIMARY KEY REFERENCES organizations,
     public_summary text, website_url text, logo_key text, display_order integer NOT NULL);
CREATE TABLE IF NOT EXISTS public_contacts (staff_ref text PRIMARY KEY REFERENCES staff_accounts,
     public_role text NOT NULL, public_email text NOT NULL, display_order integer NOT NULL);
CREATE TABLE IF NOT EXISTS documents (document_key text PRIMARY KEY, document_title text NOT NULL,
     document_type text NOT NULL, period_start date, period_end date, summary text, file_key text NOT NULL,
     published_at timestamptz);
CREATE TABLE IF NOT EXISTS pages (slug text PRIMARY KEY, published_revision_no integer);
CREATE TABLE IF NOT EXISTS page_revisions (slug text REFERENCES pages, revision_no integer,
     title text NOT NULL, search_description text, created_by text NOT NULL REFERENCES staff_accounts,
     created_at timestamptz NOT NULL, published_by text REFERENCES staff_accounts, published_at timestamptz,
     PRIMARY KEY(slug,revision_no));
CREATE TABLE IF NOT EXISTS page_sections (slug text, revision_no integer, section_key text,
     heading text, body text NOT NULL, display_order integer NOT NULL, PRIMARY KEY(slug,
        revision_no,section_key), FOREIGN KEY(slug,revision_no) REFERENCES page_revisions);
CREATE TABLE IF NOT EXISTS planned_visits (visit_ref text PRIMARY KEY, assigned_staff_ref text NOT NULL REFERENCES staff_accounts,
     work_ref text NOT NULL REFERENCES work_items, planned_date date NOT NULL, visit_status text NOT NULL);
CREATE TABLE IF NOT EXISTS field_entries (entry_ref text PRIMARY KEY, client_submission_uuid uuid NOT NULL UNIQUE,
     visit_ref text REFERENCES planned_visits, work_ref text NOT NULL REFERENCES work_items,
     recorded_by text NOT NULL REFERENCES staff_accounts, entry_type text NOT NULL, visit_date date NOT NULL,
     latitude numeric NOT NULL, longitude numeric NOT NULL, note text, device_saved_at timestamptz NOT NULL,
     server_received_at timestamptz);
CREATE TABLE IF NOT EXISTS entry_reviews (entry_ref text REFERENCES field_entries, review_no integer,
     review_status text NOT NULL, reviewer_ref text REFERENCES staff_accounts, reviewed_at timestamptz,
     review_note text, PRIMARY KEY(entry_ref, review_no));
CREATE TABLE IF NOT EXISTS people_counts (entry_ref text PRIMARY KEY REFERENCES field_entries,
     people_served integer NOT NULL CHECK (people_served>=0));
CREATE TABLE IF NOT EXISTS business_measurements (entry_ref text PRIMARY KEY REFERENCES field_entries,
     reporting_month date NOT NULL, employees integer NOT NULL, hours_worked numeric NOT NULL,
     monthly_revenue numeric NOT NULL, currency char(3) NOT NULL);
CREATE TABLE IF NOT EXISTS media_assets (asset_ref text PRIMARY KEY, entry_ref text REFERENCES field_entries,
     asset_type text NOT NULL, storage_key text, story_body text, caption text, alt_text text,
     publication_status text NOT NULL);
CREATE TABLE IF NOT EXISTS asset_consents (asset_ref text REFERENCES media_assets, consent_no integer,
     person_label text NOT NULL, consent_giver text NOT NULL, giver_role text NOT NULL,
     consent_at timestamptz NOT NULL, withdrawn_at timestamptz, PRIMARY KEY(asset_ref,consent_no));
CREATE TABLE IF NOT EXISTS page_featured_assets (slug text, revision_no integer, asset_ref text REFERENCES media_assets,
     display_order integer NOT NULL, PRIMARY KEY(slug,revision_no,asset_ref), FOREIGN KEY(slug,
        revision_no) REFERENCES page_revisions);
CREATE TABLE IF NOT EXISTS inquiry_types (inquiry_type_code text PRIMARY KEY,label text NOT NULL);
CREATE TABLE IF NOT EXISTS support_types (support_type_code text PRIMARY KEY,label text NOT NULL);
CREATE TABLE IF NOT EXISTS support_paths (path_key text PRIMARY KEY, audience_label text NOT NULL,
     inquiry_type_code text NOT NULL REFERENCES inquiry_types,path_copy text);
CREATE TABLE IF NOT EXISTS contacts (email text PRIMARY KEY, first_name text NOT NULL,
     last_name text NOT NULL, phone text, country text NOT NULL, state_or_province text);
CREATE TABLE IF NOT EXISTS organization_contacts (organization_key text REFERENCES organizations,
    email text REFERENCES contacts, organization_role text, PRIMARY KEY(organization_key,email));
CREATE TABLE IF NOT EXISTS inquiries (inquiry_ref text PRIMARY KEY,email text NOT NULL REFERENCES contacts,
    inquiry_type_code text NOT NULL REFERENCES inquiry_types,organization_key text REFERENCES organizations,
    assigned_staff_ref text REFERENCES staff_accounts,giving_range text,university text,
    program text,message text NOT NULL,newsletter_opt_in boolean NOT NULL,consent_to_contact boolean NOT NULL,
    source_page text NOT NULL,submitted_at timestamptz NOT NULL,assigned_at timestamptz,
    submitted_details text);
CREATE TABLE IF NOT EXISTS inquiry_pillars (inquiry_ref text REFERENCES inquiries, pillar_code text REFERENCES pillars,
    PRIMARY KEY(inquiry_ref,pillar_code));
CREATE TABLE IF NOT EXISTS inquiry_support_types (inquiry_ref text REFERENCES inquiries,
    support_type_code text REFERENCES support_types,PRIMARY KEY(inquiry_ref,support_type_code));
CREATE TABLE IF NOT EXISTS inquiry_status_events (inquiry_ref text REFERENCES inquiries,
    event_no integer,status text NOT NULL,changed_by text REFERENCES staff_accounts,occurred_at timestamptz NOT NULL,
    PRIMARY KEY(inquiry_ref,event_no));
CREATE TABLE IF NOT EXISTS inquiry_messages (inquiry_ref text REFERENCES inquiries,message_no integer,
    message_type text NOT NULL,body text NOT NULL,approved_by text REFERENCES staff_accounts,
    sent_at timestamptz,delivery_state text,PRIMARY KEY(inquiry_ref,message_no));
CREATE TABLE IF NOT EXISTS opportunities (opportunity_ref text PRIMARY KEY,pillar_code text NOT NULL REFERENCES pillars,
    title text NOT NULL,description text NOT NULL,eligibility text,deadline timestamptz NOT NULL,
    status text NOT NULL,funding_cap numeric,currency char(3),contact_email text);
CREATE TABLE IF NOT EXISTS opportunity_deliverables (opportunity_ref text REFERENCES opportunities,
    deliverable_no integer,description text NOT NULL,PRIMARY KEY(opportunity_ref,deliverable_no));
CREATE TABLE IF NOT EXISTS applications (application_ref text PRIMARY KEY,opportunity_ref text NOT NULL REFERENCES opportunities,
    lead_email text NOT NULL REFERENCES contacts,team_name text NOT NULL,university text NOT NULL,
    program text,proposal text NOT NULL,proposed_start date,proposed_end date,requested_funding numeric,
    currency char(3),contact_consent boolean NOT NULL,submitted_at timestamptz NOT NULL,
    status text NOT NULL);
CREATE TABLE IF NOT EXISTS rubric_criteria (opportunity_ref text REFERENCES opportunities,
    criterion_code text,label text NOT NULL,max_score integer NOT NULL CHECK(max_score>0),
    PRIMARY KEY(opportunity_ref,criterion_code));
CREATE TABLE IF NOT EXISTS application_reviews (application_ref text REFERENCES applications,
    reviewer_ref text REFERENCES staff_accounts,submitted_at timestamptz,recommendation text,
    review_note text,PRIMARY KEY(application_ref,reviewer_ref));
CREATE TABLE IF NOT EXISTS review_scores (application_ref text,reviewer_ref text,criterion_code text,
    score integer NOT NULL CHECK(score>=0),PRIMARY KEY(application_ref,reviewer_ref,criterion_code),
    FOREIGN KEY(application_ref,reviewer_ref) REFERENCES application_reviews);
CREATE TABLE IF NOT EXISTS awards (application_ref text PRIMARY KEY REFERENCES applications,
    decided_by text NOT NULL REFERENCES staff_accounts,decision_at timestamptz NOT NULL,
    amount numeric NOT NULL CHECK(amount>=0),currency char(3) NOT NULL);
CREATE TABLE IF NOT EXISTS milestones (application_ref text REFERENCES awards,milestone_no integer,
    title text NOT NULL,due_date date NOT NULL,planned_amount numeric NOT NULL,PRIMARY KEY(application_ref,milestone_no));
CREATE TABLE IF NOT EXISTS progress_reports (application_ref text,milestone_no integer,
    report_no integer,submitted_at timestamptz NOT NULL,summary text NOT NULL,file_key text,
    reviewed_by text REFERENCES staff_accounts,review_status text NOT NULL,PRIMARY KEY(application_ref,
        milestone_no,report_no),FOREIGN KEY(application_ref,milestone_no) REFERENCES milestones);
CREATE TABLE IF NOT EXISTS disbursements (application_ref text,milestone_no integer,payment_no integer,
    released_at timestamptz NOT NULL,amount numeric NOT NULL,payment_reference text,PRIMARY KEY(application_ref,
        milestone_no,payment_no),FOREIGN KEY(application_ref,milestone_no) REFERENCES milestones);
-- Optional extension for team-only progress report access. Store hashes, never the tokens.
CREATE TABLE IF NOT EXISTS team_report_access (token_hash text PRIMARY KEY,application_ref text NOT NULL REFERENCES awards,
    expires_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS field_entries_work_idx ON field_entries(work_ref);
CREATE INDEX IF NOT EXISTS application_opportunity_idx ON applications(opportunity_ref);


CREATE TABLE IF NOT EXISTS public_submission_receipts (submission_ref text PRIMARY KEY,
     received_at timestamptz NOT NULL);
