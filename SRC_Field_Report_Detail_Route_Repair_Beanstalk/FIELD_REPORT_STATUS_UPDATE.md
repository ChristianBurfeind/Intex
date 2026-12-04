# Field report status dashboard

The Field App's **My reports** and **Sync center** pages now show status counts and filters:

- **Waiting to upload**: a locally saved report that has not successfully synchronized.
- **Pending approval**: a sent report without an approved or rejected review decision.
- **Approved**: a report whose latest known review decision is approved.
- **Needs attention**: a rejected report or a local sync conflict/other unresolved state.

Choose **All** to see everything. Each count and filter uses the same deduplicated list of server reports and locally saved reports. When online, the app fetches the server's current statuses; offline, it displays locally available information, which may be stale for previously sent reports. The existing Sync now button remains available.

This update does not modify Aurora tables, approval workflows, or synchronization rules. It increments the field app's service worker cache version so users receive the updated interface after deployment.

## Smoke test

1. Open My reports while online; check that pending/approved totals match existing submitted reports.
2. Select each filter and confirm only matching reports appear.
3. Go offline and create a report; confirm it appears under Waiting to upload.
4. Reconnect, sync, and refresh My reports; confirm it moves to Pending approval.
5. Approve the report in admin; reopen My reports online and confirm it moves to Approved.
6. Check Sync center, including offline behavior and existing report-detail links.
