# SR&C Field Reporter v0.2 — schema integration prototype

Use a disposable local PostgreSQL database first. This replaces v0.1's simplified tables with the supplied srca schema. No AWS credentials are required for local testing. Node 20+ and PostgreSQL are required.

## Local setup (Mac / VS Code terminal)
1. Extract ZIP, open folder in VS Code. Run `npm install`.
2. Run `createdb srca_dev` (or create it in pgAdmin). Run `psql -d srca_dev -f sql/srca_schema.sql`, then `psql -d srca_dev -f sql/srca_seed.sql`, then `psql -d srca_dev -f sql/local-demo-only.sql`. The last script activates fictional accounts ONLY in the local test database. Never run these scripts on the existing AWS database.
3. Run `cp .env.example .env`. Edit DATABASE_URL to match your local PostgreSQL user/password and choose DEMO_PASSWORD. URL-encode special characters in passwords. Run `npm start`.
4. Open http://localhost:3000. Sign in as lani@example.org with your demo password. The water station and poultry pilot come from your seed data. Jamie (jamie@example.org) is an editor, not a field worker; use the review API rather than field UI for Jamie.
5. v0.2 uses a new IndexedDB name so prototype IDs cannot accidentally sync into the real schema. Existing v0.1 records remain in the old database; sync/export them separately before retiring v0.1. Do not clear browser data if it contains unsynced work.

## Acceptance test
Sign in online, wait for service worker activation, reload once. Chrome DevTools > Sensors: simulate GPS. Network > Offline: reload, select a project, capture GPS, add up to five fictional photos with typed consent names (one per line), save. Repeat ten times; eleventh should be blocked. Reopen offline and confirm queue persists. Reconnect with app open; automatic sync or Sync Now should send records. In pgAdmin run:

```sql
SELECT e.entry_ref,e.work_ref,e.client_submission_uuid,r.review_status,s.sync_status
FROM srca.field_entries e JOIN srca.entry_reviews r USING(entry_ref)
JOIN srca.field_sync_status s USING(entry_ref)
WHERE e.entry_ref LIKE 'FR-%' AND e.recorded_by='DEMO-LANI';
SELECT a.entry_ref,count(*) FROM srca.media_assets a WHERE asset_type='photo' GROUP BY a.entry_ref;
```
Seed already contains three entries; compare before/after counts. Retry sync and confirm no duplicate UUIDs. Verify people_counts, business_measurements, asset_consents, media_uploads, entry_versions and audit_events. Local photos are in private-media (not served publicly). Test interrupted requests and actual phones before acceptance. HTTPS required on phones; localhost exception is only on the same device.

## AWS / GitHub integration
Commit source, not .env, node_modules or private-media. GitHub Pages cannot run Express. Coordinate with shared app team: current PWA uses root URLs and service worker scope; deploy to a separate field subdomain or adapt routes/scope before sharing a domain. Use private RDS connectivity and least-privilege database role with access to srca schema and required tables/views. Configure DATABASE_URL through Secrets Manager, trusted RDS CA via DB_CA_FILE (avoid disabling TLS verification). Set S3_BUCKET and AWS_REGION for private photo storage, grant deployment IAM role PutObject to the intended prefix; no static access keys in source. Use a separate staging database/bucket. Do not rerun schema or seed on existing AWS database. Production startup intentionally refuses demo auth; integrate team's real identity provider and auth_subject mapping first. No AI is needed for field capture.

## Boundaries / decisions
- SQL transactions and UUID-based retry detection; photos uploaded before commit, deterministic keys permit retry, but failed transactions can leave orphan files; cleanup needed. No byte-level resume or closed-app background sync yet. S3 uses whole compressed photos. Local filesystem is for testing only.
- Existing schema unchanged. GPS accuracy/time and draft consent confirmation preserved in version JSON. Typed names assume self-consent; client must approve wording, guardian workflow, signatures, retention and privacy before real data. No drawn signature yet.
- Business metrics only for businesses, reporting month required, currency SBD. Project entries map to people_served; business entries to business_metrics. Planned visit linking not yet implemented. Active/pilot work items shown.
- Conflict payloads and private photo copies preserved in entry_versions/sync_conflicts for same-owner retries; UI compares but does not resolve; no shared editing or admin resolution UI. Conflicts remain in queue. Admin review API read-only; publishing belongs to shared admin app. No public data is approved by this app.
- Demo sessions are in-memory (30 days or server restart); local offline timestamp 365 days, warning 30 days before expiry. Not secure production offline authorization. Need real refresh/revocation and device security. Browser storage can be evicted; request persistence. Auto sync while app open only.
- Syntax checks performed, not live PostgreSQL/S3/browser acceptance tests. Do not use real personal data or deploy publicly yet.

## Version 0.3 upgrade (local testing)
Keep the same localhost origin and IndexedDB database. Do not clear site data.
Stop the old server, copy your existing .env privately to this version, and run:

```sh
npm install
psql -d srca_dev -f sql/field-sessions.sql
npm start
```

Close all tabs/windows of the old app and reopen online to activate the new service worker. An existing in-memory token requires one online sign-in. New hashed bearer sessions survive restarts and expire after 365 days; demo authentication remains local only. Ask your database owner to apply the additive migration and grant the runtime role SELECT/INSERT before any shared deployment. Revoke sessions by deleting the corresponding rows. No production authentication is implemented.

Recovery is available on sign-in and Settings. Export an encrypted backup with a strong unique password, verify the downloaded file, then optionally type DISCARD and confirm. This removes only pending records in the current database. Older prototype databases are not migrated. Never assign another worker's entries to a new account. The administrator can decrypt a backup on a trusted machine using `BACKUP_PASSWORD=... node tools/decrypt-backup.js input.srcabackup output.json` (avoid putting actual passwords in shell history; set the environment securely). The output is sensitive plaintext. There is no automatic import or account reset; an administrator must verify ownership and arrange recovery. Local IndexedDB remains unencrypted and anyone with device access can attempt export/discard; production needs device access controls and a reviewed recovery policy.

Test: create an offline record, reconnect and renew with the same account; restart Node and verify a newly issued token still works; attempt another account with a pending record; export and decrypt a fictional backup, verify photos and consent, then discard; install an update with a pending record and verify it remains. Test only fictional data. Close other tabs before recovery to avoid concurrent edits. Browser and database integration tests remain outstanding.

## Version 0.4 — conditional reporting
Projects offer Project visit (four categories) or Business report; businesses offer Business report or Business Activity. Business metrics require a reporting month. Category details are stored offline in the existing IndexedDB and synced in entry_versions.version_payload (JSON); /api/review exposes the initial report payload to authorized reviewers. Existing pending records remain compatible. No new SQL migration beyond v0.3 field-sessions.sql. Category-specific counts are not automatically mapped to people_counts (households and students are different units); public aggregate queries and admin UI need separate implementation. Test each category offline, switch conditional options, save, reconnect, and inspect entry_versions. Close all app tabs after loading online to activate the updated service worker. Do not clear site data. Existing v0.3 limitations remain, including demo authentication and untested production sync.

## Version 0.5 update from 0.4
Stop the server, overwrite the files in the update ZIP in your existing project (preserve `.env`), and run `npm start`. No new dependencies or SQL migrations. Close all app tabs and reopen online to activate the new service worker. Do not clear site data. Project entries now require a separate `fieldWorkers` count; activity choices are arrays in reportVersion 2. Existing version 1 queued records retain their original validation. Both fields are stored in `entry_versions.version_payload`. Humanitarian Other requires a description of at most 120 characters. Shared status and distribution fields describe the visit as a whole. Admin review UI must interpret both versions. Run `node tools/test-report-fields.js` for validation checks.

## Batch 3 — item lists, consent and clearer fields (report format 4)

New education reports that include uniforms/books/supplies and housing reports
that include materials delivery support up to 30 item/quantity pairs. The unit
is optional for those categories; humanitarian delivery retains its required
unit. All quantities must be positive whole numbers. Other conditional fields
and the people-count calculation remain unchanged.

Each photo now records either an explicit no-people declaration or a list of
adults consenting for themselves and parents/legal guardians consenting for
minors. The version payload records the consent format, timestamp and draft
policy version. The existing `asset_consents` table stores each named person,
the actual giver, and `self`/`guardian`; no-people photos have no fictitious
consent rows. They can sync and be reviewed privately, but the unchanged public
media rules still require a genuine, non-withdrawn consent record. Do not publish
exempt photos without a separate reviewed publication policy and implementation.
The policy bundled in `public/index.html` is a **draft**, not legal approval;
use fictional names/photos until the association approves wording and procedures.

No new database migration is needed for Batch 3. The integrated Batch 2 migration
`database/005_inquiry_submission_details.sql` remains required for that batch.
Report versions 1–3 continue to use their original validation and wire format.
The IndexedDB database name and schema remain the same. The service-worker cache
is now v17 and includes `photo-consent.js` and the policy-bearing app shell.
After deployment, open the installed app online and close/reopen it if necessary;
do not uninstall it or clear browser storage. Verify the new form before starting
real field work. Do not downgrade the backend after saving format-4 records;
older servers cannot validate the new photo format.

Run the credential-free checks from the integrated application root:

```sh
node SRCA_Field_App/tools/test-report-fields.js
node SRCA_Field_App/tools/test-batch3.js
node SRCA_Field_App/tools/test-batch3-submission.cjs
```

The last command uses simulated database and S3 clients. Test the real PWA and
Aurora integration in staging with a fictional report and photos, including
an offline save, reopen, reconnect, duplicate retry and admin review. Report
viewing/editing and version approval enhancements are planned for Batch 4.
