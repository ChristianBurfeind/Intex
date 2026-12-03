# Solomon Rise & Care (SR&C) | INTEX 2026

A connected platform for Solomon Rise & Care's public information, staff administration, and field reporting in the Solomon Islands. This repository contains a Node.js/Express public website, an administration interface, and a mobile-oriented field reporting application backed by PostgreSQL (deployed with Amazon Aurora).

**Public demonstration URL:** https://src.1-04.is404.net  
**Status:** INTEX implementation and handoff; individual features still require production validation. The course-owned `is404.net` hostname is not SR&C's permanent domain.

## What the platform does

| Component | Purpose | Entry point |
| --- | --- | --- |
| Public website | Mission, programs, businesses, impact map, accountability, involvement paths, and inquiry submissions | `/` |
| Staff administration | Review inquiries, manage contacts, review field data, and manage publishable content | `/admin` |
| Field reporter | Record project/business results, photos and notes; queue work when connectivity is limited | `/field/` |
| Shared database | Stores inquiries, project/business records, field entries, reviews, and publishing information | Aurora PostgreSQL, `srca` database/schema |

The public site is intended for donors, institutional funders, partners, and other visitors. The field app is intended for staff working with intermittent connectivity. Administrative review controls what information is made public.

## Repository layout

The uploaded snapshot has an **extra nested folder**: `SRC_Email_AWS_Deploy_Safe/`. The actual combined Node application is inside that folder, not at the outer ZIP's top level. In a normal GitHub checkout, place the contents of that folder at the repository root. The separate outer `.platform/` folder in the uploaded snapshot should be reconciled with the app's `.platform/` before deployment; do not blindly combine conflicting deployment hooks.

```text
package.json                Root Node application and workspace configuration
package-lock.json           Locked dependencies
Procfile                    Elastic Beanstalk process: web: npm start
SRCA-public site/           Public Express application and combined server
  combined.js               Mounts public, admin, and field components
  index.js                  Application factory and health routes
  lib/                      Database, email, Cognito, and other integrations
  public/                   Styles, scripts, photographs, and map assets
SRCA_Field_App/             Field reporting server, frontend, and SQL prototypes
srca-admin 7/              Staff administration frontend and backend
 database/                  SQL integration and feature migrations
AI_INQUIRY_SETUP.md         AI triage and reviewed-reply setup notes
EMAIL_SETUP_AND_HANDOFF.md  SMTP settings and provider handoff notes
test-email.js               Standalone outbound email test
.env.email.example          Example email settings (no real secrets)
.platform/                  Elastic Beanstalk deployment hooks
```

Some subproject READMEs describe earlier standalone prototypes, including local demo authentication. For the **integrated deployment**, use the root `npm start` entry point and production authentication/configuration, not the prototype demo setup.

## Technology

- **Backend:** Node.js (root `package.json` specifies Node `>=22.13`), Express.
- **Database:** PostgreSQL-compatible Aurora; application uses a shared `srca` schema.
- **Hosting:** AWS Elastic Beanstalk; public delivery via CloudFront and custom DNS.
- **Authentication:** AWS Cognito integration for staff; permissions vary by role.
- **Email:** SMTP over implicit TLS, currently implemented for port **465**.
- **Field app:** Browser-based offline queue / service-worker functionality; synchronization and conflict behavior must be acceptance-tested.
- **AI:** Optional inquiry triage and staff-reviewed reply drafting using Gemini when configured. AI drafts are not automatically sent.

## Local development

**Requirements:** Node.js compatible with the root `package.json`, npm, and a reachable PostgreSQL database with the appropriate schema and credentials.

From the **actual application root** (the folder containing `package.json` and `Procfile`):

```bash
npm ci
npm start
```

The combined app defaults to `http://localhost:3003` unless `PORT` is configured. The public website is at `/`, staff administration at `/admin`, and the field reporter at `/field/`.

**Important:** The combined app currently **cannot start without a database**: `SRCA_Field_App/server.js` explicitly requires `DATABASE_URL`. `npm ci` only installs dependencies; it does not create the database. Do not treat the standalone admin prototype or static browser cache as an accurate substitute for a complete integrated test.

For local development, provide database and other environment variables securely. In production, `combined.js` expects `SRCA_DATABASE_SECRET` and Cognito settings. The deployed database secret is resolved by the application at startup. Do not put production passwords in source code, a ZIP, or GitHub.

The field app contains disposable local-database setup scripts in `SRCA_Field_App/sql/`; read its README before using them. **Never run local seed, demo-account, or schema-recreation scripts against the existing Aurora database.**

## Configuration overview

| Setting | Purpose |
| --- | --- |
| `PORT` | HTTP listening port (default 3003 outside AWS) |
| `NODE_ENV` | Set to `production` on Elastic Beanstalk |
| `DATABASE_URL` | PostgreSQL connection used by the field app; can be supplied by the database-secret bootstrap |
| `SRCA_DATABASE_SECRET` | Secrets Manager reference for the production database connection |
| `DB_CA_FILE` | Trusted Aurora CA certificate path |
| `SRCA_COGNITO_SECRET`, `SRCA_COGNITO_CALLBACK` | Production staff sign-in integration |
| `SMTP_HOST`, `SMTP_PORT` | Outgoing SMTP server and port |
| `SMTP_USER`, `SMTP_PASSWORD` | SMTP authentication credentials |
| `EMAIL_FROM`, `EMAIL_REPLY_TO` | Sender and optional reply-to addresses |
| `EMAIL_NOTIFICATION_TO` | Optional staff-notification inbox; omit to disable |
| `GEMINI_API_KEY`, `SRCA_AI_MODEL` | Optional AI triage and draft replies |

Additional settings are documented in the component READMEs and example environment files. Treat the deployed Elastic Beanstalk environment properties and Secrets Manager references as the source of truth for live values.

## Inquiry and email workflow

1. A visitor completes the public inquiry form.
2. The application validates and saves the inquiry in Aurora.
3. A fixed, personalized acknowledgment is queued for the submitter.
4. If SMTP is configured, the server attempts delivery and tracks status in `srca.inquiry_messages` (`queued`, `sending`, `sent`, or `failed`).
5. Staff can review the inquiry in the admin portal. Optional AI triage and draft replies require human review before external sending.

**Verified during INTEX testing:** A Gmail SMTP test message was received; a public inquiry appeared in the admin portal; an initial email failure was traced to missing privileges on `srca.inquiry_messages`. The application role `srca_app` was subsequently granted `SELECT` and `UPDATE`, and the end-to-end acknowledgment was reported working after retesting. This is a point-in-time test, not a guarantee of ongoing delivery.

The demonstration sender is `notifications.upnext@gmail.com`. **SR&C must replace it with an SR&C-owned mailbox before takeover.** See `EMAIL_SETUP_AND_HANDOFF.md` for configuration and testing. The current SMTP transport supports implicit TLS on port 465; providers requiring OAuth or STARTTLS on port 587 need an adapter or a compatible relay, not merely a new email address. SR&C should configure SPF, DKIM, and DMARC on its own sending domain. The temporary course DNS is unrelated to mail authentication.

Email sending is currently best-effort inside the Node process; implement a durable retry/monitoring worker for stronger production reliability. An SMTP acceptance response does not guarantee inbox delivery.

## Database and migrations

The `database/` directory contains integration SQL, including:

- `001_app_integration.sql`
- `002_cognito_sessions.sql`
- `003_public_content_restore.sql`
- `004_inquiry_ai.sql`

Review each migration against the **current** database before applying it. Use the team's controlled migration process and backups; do not rerun migrations or seeds blindly. The app's PostgreSQL role requires narrowly scoped grants for every table and sequence it uses.

A production incident showed `permission denied for table inquiry_messages`; the application needed read/update permissions on the **`srca` schema** table, not `public.inquiry_messages`. Logs also showed a separate `field_app_sessions` permission issue that requires independent verification. Do not grant broad schema-wide privileges as a shortcut.

## AI inquiry assistance

`AI_INQUIRY_SETUP.md` describes optional Gemini-backed triage and staff-approved draft replies. Apply `004_inquiry_ai.sql` only after checking database state and required grants. The model receives limited categorical signals rather than raw inquiry messages or personal contact information. Editors/admins review suggestions and may edit drafts; generation alone does not send email. Document the model, cost, failures, and accuracy tests before claiming full acceptance.

## Deployment and operations

The root `Procfile` runs `npm start`, which launches `SRCA-public site/combined.js`. Elastic Beanstalk should receive an application ZIP whose **root** contains `package.json`, `package-lock.json`, `Procfile`, `.platform/`, and the application directories - not an additional wrapper folder.

Before deploying:

1. Pull the latest shared code and confirm it includes teammates' changes.
2. Verify no `.env`, app passwords, database passwords, private photos, or `node_modules` are included.
3. Preserve the current healthy Elastic Beanstalk application version and configuration for rollback.
4. Confirm Secrets Manager references, Aurora access, Cognito callback, and SMTP settings are still valid.
5. Deploy a new version through Elastic Beanstalk; check environment events and health.
6. Verify the CloudFront public URL and clear/invalidate affected caches only if necessary.

**Health endpoints:** `/health/live` checks process liveness; `/health/ready` checks readiness including dependencies. Test these against the deployed hostname. HTTP should redirect to HTTPS. Maintain CloudFront, origin TLS, ACM certificates, and DNS records separately from application deployments.

## Test checklist

- [ ] Homepage, About, Our Work, Impact Map, Businesses, Accountability, Get Involved, and Contact load on desktop and mobile.
- [ ] Keyboard navigation, labels, focus indicators, contrast, and image alt text are checked against WCAG 2.2 AA.
- [ ] Published projects, photos, and map pins reflect approved records rather than unreviewed field submissions.
- [ ] Inquiry saves and appears in the admin portal; automatic acknowledgment reaches a test inbox.
- [ ] Staff roles restrict viewing, editing, publishing, and exporting appropriately.
- [ ] Field staff can select the correct project/business and record ten entries offline, reconnect, and sync without loss or duplication.
- [ ] Consent and guardian-consent requirements are verified for public photos/stories.
- [ ] AI drafts cannot send without staff approval; no prohibited personal information is sent to the AI service.
- [ ] Database backups and restore, security, operational costs, and production ownership are documented and verified.

## Known limitations and handoff priorities

- The combined application needs a configured database to start; no database-free visual preview is included.
- Email retry is not durable across restarts; monitor failed/queued delivery states.
- Field-app offline photo uploads, conflict handling, and background sync have documented prototype limitations. Complete the real-device airplane-mode acceptance test before sign-off.
- The field-app and admin subproject READMEs include historical standalone instructions; reconcile them with the integrated production architecture.
- Audit and resolve outstanding database grants, including `field_app_sessions`, before field-app acceptance testing.
- Replace temporary demo email, course DNS, and team-controlled AWS access with SR&C-owned accounts and documented responsibilities.
- Validate security, MFA, accessibility, consent, backups, and running costs rather than assuming the implementation alone proves compliance.

## Additional documentation

- `EMAIL_SETUP_AND_HANDOFF.md` - SMTP setup, switching to SR&C email, testing, troubleshooting.
- `AI_INQUIRY_SETUP.md` - Gemini inquiry assistance, migrations, approval workflow.
- `SRCA-public site/README.md` - public-site internals and content management.
- `SRCA_Field_App/README.md` - field reporter, offline tests, and prototype boundaries.
- `srca-admin 7/README.md` - admin component and historical standalone setup.

## Ownership and AI use

This application was developed for the Fall 2026 INTEX SR&C project. SR&C should ultimately own the production domain, mail account, AWS account/resources, secrets, and operational documentation. The team used AI-assisted development and documentation; team members remain responsible for reviewing code, validating behavior, and disclosing AI use according to course requirements.
