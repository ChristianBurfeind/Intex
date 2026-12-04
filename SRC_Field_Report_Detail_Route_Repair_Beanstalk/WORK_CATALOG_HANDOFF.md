# SR&C Projects & Businesses - Shared Catalog

## What changed
The admin **Projects & Businesses** screen now uses the shared Aurora `srca.work_items`, `srca.businesses`, and `srca.pillars` tables when PostgreSQL is configured. Existing records appear in the list. Staff can create drafts, edit details, publish, archive, and restore records. A project or business is identified by a stable `work_ref`; editing its name does not change this identifier.

## Visibility and field reports
- **Draft:** not public and not offered for new field reports.
- **Published/active:** appears on public project/business pages and is offered in the field app's project selector when it refreshes online.
- **Archived:** hidden from public listings and from the field app's new-report selector after refresh; existing field reports are retained.
- The public site already uses the shared `work_items` table for listings and detail pages. Its map still requires separately approved coordinates and report data before pins appear.
- The field app retains offline cached selections. An archived record may remain on an offline device until it reconnects; existing offline reports are not deleted.

## AWS prerequisites
The Aurora role used by Elastic Beanstalk needs SELECT, INSERT, UPDATE on `srca.work_items`, SELECT, INSERT, UPDATE on `srca.businesses`, and SELECT on `srca.pillars`. Do not grant permissions without first checking the role and current privileges. No schema migration is introduced. Existing rows and references are preserved. Do not seed or reinitialize the production database.

## Test after deployment
1. Open Admin > Projects & Businesses and confirm the existing records are visible.
2. Create a test project as a draft; verify it is not publicly listed.
3. Publish it; check the public listing and individual detail URL, and refresh the field app online to confirm it is selectable.
4. Edit the project name and verify both applications show the new name without changing its historical report references.
5. Archive it; confirm it disappears from new public listings and refreshed field selections; confirm historical reports still exist.
6. Restore it and verify it returns. Repeat with a test business.

## Known boundaries
- Business employee counts continue to come from approved field measurements, not the listing editor.
- Public map markers require approved location/report data; creating a listing alone does not create a map pin.
- Permanent deletion is intentionally unavailable to protect historical reports and audit relationships.
- S3 photos, photo publication approvals, and visual website page content are unchanged.
- Production Aurora permissions and the end-to-end workflow have not been tested here; test with the deployment's authorized development data before treating this as production-verified.
