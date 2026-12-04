# Solomon Rise & Care Association (SR&C)

SR&C is a shared platform for field reporting, staff review, and public impact reporting in the Solomon Islands. Field staff can capture reports offline and sync them when connectivity returns. Authorized staff review report revisions and photo consent before eligible results appear publicly.

**Live site:** [src.1-04.is404.net](https://src.1-04.is404.net/)

| Interface | What it does |
| --- | --- |
| [Public website](https://src.1-04.is404.net/) | Programs, inquiries, opportunities, and approved impact. |
| [Impact Map](https://src.1-04.is404.net/impact-map) | Current and historical views of approved work using generalized locations. |
| [Staff portal](https://src.1-04.is404.net/admin) | Report review, inquiry management, website editing, and staff access. |
| [Field app](https://src.1-04.is404.net/field/) | Mobile field reporting, local drafts, sync, photos, and report revisions. |

## Repository layout

The deployable Node.js application lives in `SRC_Field_Report_Detail_Route_Repair_Beanstalk/`.

| Path within the application | Purpose |
| --- | --- |
| `SRCA-public site/` | Public Express/EJS site, shared Cognito routes, and combined server entry point. |
| `srca-admin 7/` | Staff portal, report review, and website editor. |
| `SRCA_Field_App/` | Field app, service worker, sync, report revisions, and base PostgreSQL SQL. |
| `database/` | Shared Aurora PostgreSQL migrations 001–006. |
| `.platform/` and `Procfile` | Elastic Beanstalk proxy configuration and startup command. |
| `tests/` | Node integration tests and browser workflow checks. |

## Local development

Install Node.js **22.13 or newer**, then run:

```sh
git clone https://github.com/ChristianBurfeind/Intex.git
cd Intex/SRC_Field_Report_Detail_Route_Repair_Beanstalk
npm ci
npm start
```

The combined preview listens on [localhost:3003](http://localhost:3003/) by default. The standalone public site supports SQLite for local development. Use a separate PostgreSQL database and configured Cognito test environment when testing shared database workflows and staff authentication. Set environment variables in your shell or development environment before starting the combined server.

## Database setup

Aurora PostgreSQL is the shared production database. The application uses the `srca` schema and the dedicated `srca_app` runtime role. Use a schema owner for migrations and a backup or disposable database for testing.

1. For a new database, start with `SRCA_Field_App/sql/srca_schema.sql` and the matching starter seed where sample content is appropriate.
2. Ensure the `srca_app` role exists before applying migrations that grant privileges. Apply the PostgreSQL files under `database/` in numeric order. Migration 004 requires the schema search path and the inquiry AI grants described in the setup notes.
3. Apply the live handoff’s runtime grant inventory when preparing a replacement environment. Configure runtime credentials separately and verify access with the application role.
4. Run the readiness check and exercise a signed-in workflow in staging before accepting production traffic.

The handoff rebuild SQL includes the documented migrations and synthetic 2024 and 2026 map datasets. Keep demo data clearly labeled, and use an Aurora backup or export to recover live data. The public site's standalone SQLite SQL is separate from the PostgreSQL setup.

## AWS deployment

Production runs in **US East (Ohio)**. Requests follow this path:

`Custom hostname → CloudFront → Application Load Balancer → Elastic Beanstalk EC2 → Aurora PostgreSQL`

Cognito handles staff identity. Secrets Manager supplies application credentials. Private S3 stores field photos, and Aurora stores their references, consent records, and publication state. The app resolves public photo requests subject to current approval and consent. The load balancer spans two public subnets. The current environment uses one app instance and one Aurora writer.

1. Build the Beanstalk source bundle from the **contents** of the application directory so `package.json`, `Procfile`, and `.platform/` appear at the ZIP root.
2. Exclude local secrets, dependencies, private uploads, and local database files. Upload the bundle through **Elastic Beanstalk → Upload and deploy**.
3. Set `NODE_ENV=production` and use the handoff’s saved configuration for the environment properties. Verify `SRCA_DATABASE_SECRET`, Cognito callback and client settings, and `S3_BUCKET` for field photos. Configure website-editor storage and optional email or AI settings using the guides below.
4. Wait for a healthy deployment and verify the live endpoints and workflows before marking the release complete.

## Release verification and troubleshooting

| Check | Expected behavior |
| --- | --- |
| `/health/live` | The web process returns HTTP 200. |
| `/health/ready` | The application returns HTTP 200 when the database is ready. |
| `/admin` | A signed-out browser is directed to staff sign-in. |
| `/field/` | The field app loads and can sync a test report after sign-in. |
| `/impact-map?view=then&year=2024` | Historical results load when qualifying data is present. |
| Photo workflow | A test image appears in private S3, opens in review, and appears publicly when eligible. |

If liveness fails, inspect Beanstalk events, application logs, and target group health. If readiness fails, check the Aurora connection, database credentials, TLS CA, and security-group access on PostgreSQL port 5432. For login failures, verify Cognito callbacks against the deployed hostname. For photo failures, verify the bucket configuration, instance-role permissions, the object key, and the report's approval and consent state.

Run the checked-in Node tests individually from the application directory, for example:

```sh
node --test tests/photo-publication.test.cjs
```

Use staging or disposable test data for browser workflows that submit or approve records.

## Handoff guides

- [Public site development](SRC_Field_Report_Detail_Route_Repair_Beanstalk/SRCA-public%20site/README.md)
- [Field app development](SRC_Field_Report_Detail_Route_Repair_Beanstalk/SRCA_Field_App/README.md)
- [Staff portal development](SRC_Field_Report_Detail_Route_Repair_Beanstalk/srca-admin%207/README.md)
- [Photo publication](SRC_Field_Report_Detail_Route_Repair_Beanstalk/PHOTO_PUBLICATION_HANDOFF.md) and [website editor storage](SRC_Field_Report_Detail_Route_Repair_Beanstalk/WEBSITE_EDITOR_S3_SETUP.md)
- [Email setup](SRC_Field_Report_Detail_Route_Repair_Beanstalk/EMAIL_SETUP_AND_HANDOFF.md) and [inquiry AI setup](SRC_Field_Report_Detail_Route_Repair_Beanstalk/AI_INQUIRY_SETUP.md)
- [Latest merged feature PR at the time of this handoff](https://github.com/ChristianBurfeind/Intex/pull/12)

Built for SR&C by IS 404 INTEX Section 1, Team 4.
