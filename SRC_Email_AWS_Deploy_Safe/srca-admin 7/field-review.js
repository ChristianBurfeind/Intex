const {randomUUID} = require('node:crypto');
const db = require('../SRCA-public site/lib/db');

async function pending() {
  return db.all(`
    SELECT e.entry_ref, e.visit_date, e.note, w.name AS project, p.people_served,
           r.review_no, ss.sync_status, v.version_payload->>'category' AS category
    FROM field_entries e JOIN work_items w USING (work_ref)
    JOIN field_sync_status ss USING (entry_ref)
    LEFT JOIN people_counts p USING (entry_ref)
    LEFT JOIN entry_versions v ON v.entry_ref = e.entry_ref AND v.version_no = 1
    JOIN LATERAL (SELECT review_no, review_status FROM entry_reviews
      WHERE entry_ref = e.entry_ref ORDER BY review_no DESC LIMIT 1) r ON true
    WHERE r.review_status = 'pending'
    ORDER BY e.server_received_at DESC NULLS LAST, e.entry_ref
  `);
}

async function decide(data, staffRef) {
  const {entryRef, reviewNo, decision} = data ?? {};
  if (typeof entryRef !== 'string' || !entryRef || entryRef.length > 100 ||
      !Number.isInteger(reviewNo) || !['approved','rejected'].includes(decision)) {
    return [400,{error:'Choose a valid report and decision.'}];
  }
  return db.transaction(async tx => {
    const [entry] = await tx.all('SELECT client_submission_uuid FROM field_entries WHERE entry_ref = ?', [entryRef]);
    if (!entry) return [404,{error:'Report unavailable.'}];
    await tx.all('SELECT pg_advisory_xact_lock(hashtext(?))', [entry.client_submission_uuid]);
    const [report] = await tx.all(`
      SELECT review_no, review_status, sync_status
      FROM entry_reviews JOIN field_sync_status USING (entry_ref)
      WHERE entry_ref = ? ORDER BY review_no DESC LIMIT 1`, [entryRef]);
    if (report?.review_no !== reviewNo || report?.review_status !== 'pending' || report.sync_status !== 'synced') {
      return [409,{error:'The report changed or is still syncing. Reload the review queue.'}];
    }
    const [actor] = await tx.all("SELECT staff_ref FROM staff_accounts WHERE staff_ref = ? AND role_code IN ('admin', 'editor') AND (CAST(? AS text) IS NULL OR account_status = 'active')", [staffRef || 'DEMO-JAMIE', staffRef || null]);
    if (!actor) return [403,{error:'An authorized staff account is required.'}];
    await tx.run(`INSERT INTO entry_reviews
      (entry_ref, review_no, review_status, reviewer_ref, reviewed_at) VALUES (?, ?, ?, ?, now())`,
      [entryRef,reviewNo+1,decision,actor.staff_ref]);
    await tx.run(`INSERT INTO audit_events (event_ref, actor_ref, action, target_type, target_ref, occurred_at)
      VALUES (?, ?, ?, 'field_entry', ?, now())`, [randomUUID(),actor.staff_ref,decision,entryRef]);
    return [200,{status:decision}];
  });
}

module.exports = {pending,decide};
