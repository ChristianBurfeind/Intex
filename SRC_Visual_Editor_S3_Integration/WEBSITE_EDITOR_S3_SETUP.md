# SR&C Visual Website Editor - S3 setup and verification

The admin editor now previews the real public Home and About pages, allows editing supported text fields, and lets staff choose either an existing S3 image or upload a JPG/PNG/WebP from their computer. Changes are saved as drafts and become public only when the page is published. The public S3 image route serves **only an image key referenced by a published page**, not arbitrary private bucket objects.

## AWS configuration (performed by the AWS administrator)

1. Keep the existing private bucket `srca-field-photos-565420067358` private. Do not turn off Block Public Access.
2. Ensure Elastic Beanstalk has `S3_BUCKET=srca-field-photos-565420067358` set for the running application (the field app already uses this variable).
3. On the Beanstalk EC2 instance role, allow `s3:ListBucket` for the bucket ARN, and `s3:GetObject` for `arn:aws:s3:::srca-field-photos-565420067358/*` (existing field photos are available for selection). Allow `s3:PutObject` only for `arn:aws:s3:::srca-field-photos-565420067358/website-media/*`. If bucket encryption requires KMS, authorize the corresponding KMS operations as well. Do not add AWS access keys to source code.
4. The app creates the `website-media/` prefix automatically when the first photo is uploaded. S3 does not require a manually created folder.
5. Keep the original deployed application version available for rollback. Use a staging environment for first integration tests.

## Staff workflow

1. Sign in with an authorized admin/editor account, open Website Editor and select Home or About.
2. Click the outlined text/photo in the live preview, or use the fields below it.
3. For a photo, use the dropdown to select a bundled website photo or an S3 object. Or use **Upload a new photo** (5 MB maximum). The upload does not publish the photo by itself.
4. Add meaningful alternative text for screen readers. Select Save Draft, then Publish Page when approved.
5. Refresh the public page and verify the selected image, alt text, and edited text. Test on a phone too.

## Important limits

- This editor changes only the content fields already supported by the Home/About/Our Work/Impact Map page editor; it does not provide arbitrary page layout editing or a drag-and-drop page builder.
- S3 photo selection is available for Home and About (the pages that currently have editable featured-photo fields). Other photos and gallery entries are not yet individually editable through this interface.
- Per project direction, existing field photos are offered for selection on the assumption that field officers obtained consent. **Administrators must still confirm public publication is appropriate**, especially for children or withdrawn consent; storage/report consent is not automatically equivalent to permission for public web publication.
- Uploaded photos remain in the private bucket; there is no deletion workflow or automated cleanup of unused uploads yet.
- The editor still requires the existing Aurora page-revision tables and appropriate SELECT/INSERT/UPDATE permissions. The code was syntax-checked but not tested against production Aurora/S3 or Cognito. Do not deploy without an integration test.

## Troubleshooting

- **Photos missing in selector:** verify `S3_BUCKET`, `s3:ListBucket`, and bucket region/role configuration.
- **Upload failed:** check 5 MB/type restrictions, `s3:PutObject`, and any bucket encryption/KMS policy.
- **Photo appears in admin but not public:** publish the page and refresh. The public image route rejects images not referenced by a published page.
- **Save fails:** check Beanstalk application logs for PostgreSQL permission errors on `srca.pages`, `srca.page_revisions`, and `srca.page_sections`; do not grant blanket database privileges.
- **Preview blank:** verify same-origin iframe permissions, browser console errors, and that the public page loads directly.
