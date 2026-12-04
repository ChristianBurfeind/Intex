# Visual editor update - integration notes

The admin editor now includes an embedded preview of the actual public page. Clicking highlighted content focuses its corresponding editing field. Editing a field updates the preview locally; Save Draft and Publish use the existing Aurora revision workflow. The existing fields remain available for keyboard navigation and screen readers.

## Fixed defect
`srca-admin 7/aurora-home.js` previously referenced an undefined `staffRef` in `save()`. The parameter is now accepted from the admin route. This removes one definite save failure; it does not prove the deployed database role has the required table privileges. Confirm Aurora permissions and test saving, publishing, refresh, and history in staging before production deployment.

## Photo limitations and next integration
The current editor photo dropdown still uses the website's bundled image list. S3 selection/upload is NOT implemented by this update. The existing S3 bucket may contain private field-report images and consent-controlled media; do not expose or publish those objects merely because they are present in S3. A production implementation needs a staff-only, approved-media API, explicit publication/consent checks, upload validation and size limits, IAM-scoped storage, and public rendering through approved media references. Verify the bucket/prefix and existing media review rules with the deployment owner before enabling S3 photos.

## Preview limits
Only currently mapped content sections are highlighted. Other website text and images remain locked. The preview uses the live published page and applies draft changes in the browser; no unpublished content is served publicly. Visual mapping is a progressive enhancement and must be checked against the deployed CSS/templates. This is not a drag-and-drop website builder.
