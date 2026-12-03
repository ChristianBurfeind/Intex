// Read field reports or handle their review and correction actions with staff authorization.
// The admin portal uses the same revision service and locking rules as the field app.
const { randomUUID } = require('node:crypto');
const db = require('../SRCA-public site/lib/db');
const { createService } = require('../SRCA_Field_App/report-revisions');
const reports = createService(db);
// Record a review against the exact version and review state presented to the reviewer.
async function decide(data, staffRef) {
    const { entryRef, reviewNo, currentVersion, decision } = data ?? {};
    if (typeof entryRef !== 'string' || !entryRef || entryRef.length > 100 ||
        !Number.isInteger(reviewNo) || !Number.isInteger(currentVersion) ||
        !['approved', 'rejected'].includes(decision)) {
        return [400, { error: 'Choose a valid report and decision.' }];
    }
    return db.transaction(async (tx) => {
        const [entry] = await tx.all('SELECT client_submission_uuid FROM field_entries WHERE entry_ref = ?', [entryRef]);
        if (!entry)
            return [404, { error: 'Report unavailable.' }];
        await tx.all('SELECT pg_advisory_xact_lock(hashtext(?))', [entry.client_submission_uuid]);
        const [report] = await tx.all(`
            SELECT review_no, review_status, sync_status, e.current_version_no, v.version_no
            FROM entry_reviews JOIN field_sync_status USING (entry_ref)
            JOIN field_entries e USING(entry_ref)
            LEFT JOIN entry_versions v ON v.entry_ref=e.entry_ref AND v.version_no=e.current_version_no
            WHERE e.entry_ref = ? ORDER BY review_no DESC LIMIT 1`, [entryRef]);
        if (report?.review_no !== reviewNo || report?.current_version_no !== currentVersion ||
            report?.review_status !== 'pending' || report.sync_status !== 'synced') {
            return [409, { error: 'The report changed or is still syncing. Reload before reviewing.' }];
        }
        const [actor] = await tx.all("SELECT staff_ref FROM staff_accounts WHERE staff_ref = ? AND role_code IN ('admin', 'editor') AND account_status = 'active'", [staffRef]);
        if (!actor)
            return [403, { error: 'An authorized staff account is required.' }];
        await tx.run(`INSERT INTO entry_reviews
            (entry_ref, review_no, review_status, reviewer_ref, reviewed_at, version_no)
            VALUES (?, ?, ?, ?, now(), ?)`, [entryRef,
            reviewNo + 1,
            decision,
            actor.staff_ref,
            report.version_no ?? null]);
        await tx.run(`INSERT INTO audit_events (event_ref, actor_ref, action, target_type, target_ref, occurred_at)
            VALUES (?, ?, ?, 'field_entry', ?, now())`, [randomUUID(), actor.staff_ref, decision, entryRef]);
        return [200, { status: decision }];
    });
}
module.exports = { ...reports, decide };
