# Public content repair

Based on integrated Intex-main.zip. Copy the changed files into the same repository paths. No changes to Cognito, AWS secrets, TLS, field app, admin, approval SQL, or media authorization.

Run database/003_public_content_restore.sql once using the existing authorized migration workflow against staging Aurora first. It restores missing public editorial lookup rows and fills blank history/legal fields without overwriting existing nonblank values. Founder biographies come from the existing standalone public seed, not the client profile; confirm them before public release. No demo projects or metrics are inserted. The company profile PDF remains subject to the existing published-document and S3 workflow; upload/approve it separately if missing.

Code provides fallback copy for missing profile, partners and support paths; database rows take precedence. Existing inquiry types are required for audience-specific links. Do not run the standalone db:init against Aurora.

Test /about, /our-work, /our-work/basic_needs, /our-work/jobs, /our-work/education, legacy hyphenated URLs, /businesses, /get-involved, /inquiry, /accountability and footer. Verify inquiry submissions in admin and approved-only results. Existing demo data must be reviewed/removed before launch.
