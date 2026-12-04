# Visual Website Editor Update

This deployment updates the admin website editor and the public templates together.

## Changes
- Removed the duplicate Projects & businesses link from the top page selector (the sidebar still links to it).
- Added Contact and Accountability to editable page tabs and their matching Aurora CMS routes.
- Page links inside the embedded public-site preview now switch to the matching editable page when available. Links to pages outside the editor show an explanatory message instead of navigating the iframe away.
- Replaced filename/S3-key dropdowns with keyboard-accessible image thumbnail choices; upload from computer remains available.
- Added separate editable homepage hero and community photos, and retained the About page founders photo.
- Added editable Accountability introduction and two explanatory paragraphs. Contact introduction is editable; contact details remain database-managed, not editable in this content tool.
- Existing draft/publish and revision controls are retained.

## Important limitations and checks
- This is a code update, not a verified live Aurora/S3 integration test. Verify Save Draft, reload, Publish, and image replacement after deploying.
- Only image placements explicitly supported by the editor are editable. Other galleries, field-report images and database-generated content remain managed by their existing workflows.
- S3 photo library can display private bucket photos to authenticated staff; public photo access still requires selection in a published page revision.
- The public website's navigation links and interactive forms are intentionally not executable inside the editor preview.
- Ensure `srca_app` has the necessary permissions on `srca.pages`, `srca.page_revisions`, `srca.page_sections` and related tables; errors should be diagnosed from logs before changing permissions.
- Keep the previous working Elastic Beanstalk application version available for rollback.
