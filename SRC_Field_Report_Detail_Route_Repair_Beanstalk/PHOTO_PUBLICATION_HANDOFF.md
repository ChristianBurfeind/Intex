# Field photograph approval and public galleries

## Workflow
1. A field worker uploads photographs with consent information and submits a report.
2. An administrator approves the field report in **Field Reports**.
3. An admin/editor opens **Public Photo Approval** in the sidebar and reviews eligible photographs.
4. **Approve for public website** publishes that photograph on the linked project/business detail page. **Remove from public website** hides it again.
5. Public project/business detail pages display published photos in a swipeable, keyboard-accessible gallery. No metrics or employee counts were changed.

Photos are not made public automatically by report approval. Public media requests continue to check report approval, current report version, consent records, withdrawal state, and publication status on every request. Private S3 bucket permissions are unchanged.

## AWS and database prerequisites
- This release requires the existing Aurora tables `srca.media_assets`, `srca.asset_consents`, `srca.entry_versions`, `srca.entry_reviews`, and `srca.audit_events`.
- The Beanstalk application role `srca_app` needs SELECT on these tables and UPDATE of `media_assets.publication_status`. The existing `database/006_report_revisions.sql` includes these grants. Check the deployed database before changing permissions.
- `S3_BUCKET` and the existing field photo GetObject permission remain necessary. No new S3 bucket or public ACL is needed.
- Only active admin/editor staff may publish or unpublish. Photo review actions are logged in `audit_events`.

## Test after deploying
1. Verify the Beanstalk environment is healthy and the existing public site still works.
2. Open a previously approved field report that contains a photo and valid consent.
3. Open **Public Photo Approval**. Confirm its photo appears but is not public by default.
4. Click **Approve for public website**; verify the related project/business detail page displays the photo.
5. Use next/previous buttons, swipe/scroll, and keyboard focus on the gallery.
6. Click **Remove from public website** and verify the photo disappears after refresh.
7. Confirm a pending/rejected report photo never appears in the approval list or on public pages.
8. Verify a withdrawn consent or replaced report version prevents public access.

## Limitations
- The approval queue is for photos linked to current, approved, versioned field reports. Legacy reports without a version payload are not displayed.
- The gallery is on individual project/business detail pages; it does not replace manually curated editorial photos on other pages.
- The admin approval interface does not yet provide per-photo captions or image reordering.
- This package was not tested against live AWS; retain the last working application version for rollback.
