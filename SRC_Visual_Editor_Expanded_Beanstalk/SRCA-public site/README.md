# Solomon Rise & Care Association · Public site

A Node.js and Express website with EJS views. The public site runs on its own. Its database tables use the names and keys from the team’s SRCA ERD. The class CRUD example informed the use of CommonJS, Express routes, EJS and Knex for PostgreSQL.

## Run it on your Mac

1. Unzip the project and open **SRCA-public** in VS Code. Open Terminal → New Terminal inside that folder.
2. Use Node **22.13 or newer** (Node 24 works). Check with `node -v`.
3. Run:

   ```sh
   npm ci
   npm start
   ```

4. Open **http://localhost:3000**. Use Control-C to stop. Use `npm run dev` while editing to restart Node on code changes.

The default local site saves submissions to `data/public-site.sqlite`. The home, About, programs, contacts and company profile contain supplied client information. The live map, individual businesses, stories and open university calls start empty until records are published. Missing metrics display a dash, not a claimed zero.

**For a class walkthrough**, stop the server and run `npm run demo`. Open the same address. This creates a separate local database with clearly labelled sample projects, a business, map locations, a story and an open call with a working application. Use `npm start` again for the ordinary site. Demo mode refuses PostgreSQL and production environments. Neither database is included in the ZIP.

## Where to edit

| File or folder | Purpose |
| --- | --- |
| `index.js` | Express setup, optional routers, health endpoints and startup |
| `routes/public.js` | Public GET routes, inquiry and application POST routes |
| `routes/reports.js` | Private awarded-team milestones and progress reports |
| `views/` | EJS pages. Shared navigation, map, validation and form parts are in `views/partials/` |
| `public/styles.css` | Spacing, colours, waves and mobile layout |
| `lib/content.js` | Source-based program descriptions and replaceable image slots |
| `lib/public-data.js` | Approval, consent and public profile queries |
| `lib/submissions.js` | Form validation and transactional writes |
| `db/schema.sql`, `db/seed.sql` | Public-site portion of the ERD and initial organization content |
| `storage/documents/company-profile.pdf` | Original supplied company profile, served via its publication record |

The seed runs with conflict protection. To change an **existing** record, update that row using SQL or the admin portal. Editing seed text alone only affects newly initialized databases.

## Photos

The home banner currently uses a lightweight illustrated coastline. It is a visual placeholder, not a photograph of an SRCA project. For a permanent, cleared landscape or organization photo:

1. Export the photo as WebP. A wide 1500–1600px image works well for the home banner. Keep its main subject on the right to leave space for the headline. Aim for about 100–180 KB.
2. Place it in `public/photos/` under the matching filename from `lib/content.js`: `home-hero.webp`, `education.webp`, `basic-needs.webp`, `job-creation.webp` or `founders.webp`.
3. Write its alt text in the corresponding `placements` entry. Reload the page.

Use **the governed media flow below for identifiable people, field photos and stories**. The public photo folder is for assets cleared for permanent public display. Static files can be retrieved directly. A consent withdrawal on a field asset is enforced through the checked media route.

## Use the team PostgreSQL database

1. Copy `.env.example` to `.env` locally. Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`, or use `DATABASE_URL`. For RDS use TLS with `DB_SSL=true` and the appropriate CA file. Supply secrets through Beanstalk/Secrets Manager for deployment.
2. On an **empty development database**, run `npm run db:init` with migration credentials. It installs and seeds only the public-site slice. If a teammate has already installed the schema, compare their DDL and lookup codes first. The initializer does not alter existing tables or replace their data. Add the integration extensions listed below if needed.
3. Start with `npm start`. PostgreSQL mode does **not** run migrations at server startup. In production, PostgreSQL and a shared `FORM_SECRET` are required.
4. Set `PORT` as needed. For team links set `PUBLIC_ORIGIN` to the HTTPS site. Set `TRUST_PROXY_HOPS` to match the verified proxy topology. Use the same form secret across instances. Set shared edge rate limits when scaling; the included ten-minute limit is per process.
5. Elastic Beanstalk can start the app with the included `Procfile`. Health endpoints: `/health/live` and `/health/ready`. Configure HTTPS and HTTP redirection at the load balancer.

Private media and PDFs default to `storage/media/` and `storage/documents/`. For S3, set `CONTENT_BUCKET` and `AWS_REGION`. Upload the company profile to `documents/company-profile.pdf`. Store other keys under `media/` or `documents/` and put the relative key, without the prefix, in the row. The server reads objects with its IAM role after checking the database. Keep the bucket private. For deployment, use a CDN for static CSS, JavaScript and branding only. Bypass caches for HTML, forms, `/media/`, `/documents/` and private team routes.

## Connect the admin and field apps

Both teammates can export an `express.Router()`. Import them in the `start()` function in `index.js` and pass them into the existing factory:

```js
const adminRouter = require('./admin/routes');
const fieldRouter = require('./field/routes');
const app = makeApp({ adminRouter, fieldRouter });
```

Use this app in the existing `listen` call. The factory mounts them at **/admin** and **/field** and enables their footer links. Each router owns its authentication, staff permissions, request parser and static assets within its prefix. Scope the field service worker to `/field/`. Pass different options or change the mounting block if the team hosts those apps elsewhere. The public service worker never stores submissions, team pages or beneficiary photos.

| Public workflow | Shared database contract |
| --- | --- |
| Inquiries | A POST to `/contact` normalizes the email, reuses the existing contact, associates the organization, inserts an inquiry, records multiple pillars and support types, and creates a **New** status event. The admin portal assigns the owner and records subsequent changes. |
| Email | Each accepted inquiry creates a **queued** acknowledgement in `inquiry_messages`. The team's SES worker must send it and record delivery. Assignment alerts belong to the admin assignment workflow. No AWS email credentials or verified sender domain were supplied. |
| Public pages | Use the path without the leading slash as the page slug, or `home`. Public views read only the revision indicated by `pages.published_revision_no`, with a publisher and timestamp. Ordered published sections render below core page content. The first eligible featured photo on the published home revision overrides the illustrated hero. |
| Projects and map | Use `work_items` with status **published**, **active** or **completed** for public profiles. Use a different status for drafts. Add a `businesses` row for a business. Pins require both a reviewed field entry and an approved `public_locations` row. Never put private residential coordinates or private notes in public profile fields. Project detail pages link to Google Maps using the approved location. |
| Field results | Write `field_entries`, counts or business measurements, then append ordered `entry_reviews`. Only the latest review counts, and it must be **approved** with reviewer and review time. **When editing an approved entry, append a pending review in the same transaction.** The home and pillar pages count approved entries, sum service contacts (not unique people), and sum the latest reported headcount per business. Each summary has an as-of date. Business profiles give the measurement’s own reporting month and the public operating-cost progress note. |
| Photos and stories | Attach `media_assets` to an approved entry. Use **photo** or **story** and publication status **published**. Require consent for every person before setting that status, including guardian consent for children. The site requires consent records and suppresses an asset when any consent is withdrawn. It does not expose internal field notes, raw GPS, or consent-giver names. `GET /media/:ref` rechecks access every time. |
| Leadership, partners, contact and reports | Edit `leadership_profiles`, `public_partners`, `public_contacts` and `documents`. Annual reports use type **annual**, governance documents **governance**. Supply PDFs and a publication timestamp. |
| University applications | Publish `opportunities` with status **open**, a future deadline and a supported pillar. Add `opportunity_deliverables` and `rubric_criteria`. Eligible calls accept real applications. A POST rechecks availability in the same transaction as submission. |
| Awards and funding | The admin team owns scoring, decisions and payment authorization. Store rubrics, `application_reviews`, `review_scores`, `awards`, `milestones` and `disbursements`. Validate that each criterion belongs to the application’s opportunity, scores stay inside the rubric, and releases follow approved progress. The public project board never publishes proposal text or applicant contact details. |
| Team reports | After a staff decision creates an award, generate a private link with `node --env-file-if-exists=.env scripts/team-link.js APPLICATION_REF`. Send it privately to the approved lead. The team can see its own planned and released funds and submit reports for its milestones. Issuing a new link revokes the old one. Delete its `team_report_access` row to revoke it immediately. Links expire after 90 days. Tokens are hashed at rest. Redact team-report URLs from proxy/access logs. |

**Integration extensions.** `team_report_access` stores hashed private team links. `public_submission_receipts` prevents duplicate form submissions. Other included tables use the logical table/field names in the supplied ERD. This is a public application and integration slice, not the full 55-table database assignment.

## Content sources and handoff

- **SRCA company profile.** Program descriptions, faith-based values, local decision-making, P.O. box, office address, telephone numbers, public email, contributors, financial oversight and registration reference. The original PDF is available on Accountability. It is not labelled as an annual report.
- **SRCA founders bio.** Corey and Janis Lindley’s founding story, professional background and charitable work. They are identified as founders. The listed contact channels belong to the Honiara office. Publish named staff contacts and any additional board members through the ERD tables when confirmed.
- **INTEX brief.** Three pillars, establishment in 2025 and the employment model. Impact numbers in earlier mockups are not client data. No unverified live business profiles, project GPS points, open funding calls, board seats, spending percentages or financial statements are seeded.
- **Brand and geography.** Supplied SR&C mark, original decorative coastline illustration, and a bundled map drawn from Natural Earth country outlines distributed by [datasets/geo-countries](https://github.com/datasets/geo-countries). The map loads without remote tiles or an API key. The country selector uses ISO 3166 country names.
- **Before publishing.** Supply approved photography, business names and financial progress, current opportunities, named public staff contacts, annual reports and any further governance files. Confirm legal and privacy text with SRCA. Configure production storage, TLS, email, database backups, least-privilege grants and team access. Verify the combined application on the target network and devices.
- **Course disclosure.** This public-site source, page layouts, placeholder illustration and integration notes were drafted with AI assistance using the team's references. Update the team’s final disclosure with actual review, changes and testing.

