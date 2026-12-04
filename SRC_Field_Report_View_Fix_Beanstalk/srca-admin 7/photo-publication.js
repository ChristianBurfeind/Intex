// Explicit public-photo approval. Report approval alone never publishes a photo.
const db = require('../SRCA-public site/lib/db');
const { randomUUID } = require('node:crypto');
const eligibility = `FROM media_assets m
 JOIN field_entries e ON e.entry_ref=m.entry_ref
 JOIN work_items w ON w.work_ref=e.work_ref
 JOIN entry_versions v ON v.entry_ref=e.entry_ref AND v.version_no=e.current_version_no
 JOIN LATERAL (
   SELECT r.review_status,r.version_no,r.reviewer_ref,r.reviewed_at
   FROM entry_reviews r WHERE r.entry_ref=e.entry_ref ORDER BY r.review_no DESC LIMIT 1
 ) r ON true
 CROSS JOIN LATERAL jsonb_array_elements(COALESCE(v.version_payload->'photos','[]'::jsonb)) WITH ORDINALITY ph(photo,position)
 WHERE m.asset_type='photo' AND ph.photo->>'storageKey'=m.storage_key
 AND lower(r.review_status)='approved' AND r.reviewer_ref IS NOT NULL AND r.reviewed_at IS NOT NULL
 AND (r.version_no=e.current_version_no OR (r.version_no IS NULL AND NOT EXISTS
   (SELECT 1 FROM entry_versions v2 WHERE v2.entry_ref=e.entry_ref AND v2.version_no=e.current_version_no)))
 AND EXISTS (SELECT 1 FROM asset_consents c WHERE c.asset_ref=m.asset_ref)
 AND NOT EXISTS (SELECT 1 FROM asset_consents c WHERE c.asset_ref=m.asset_ref AND c.withdrawn_at IS NOT NULL)`;
async function list() {
  return db.all(`SELECT m.asset_ref,m.entry_ref,m.publication_status,w.name AS work_name,
    w.work_ref,e.current_version_no AS version_no,(ph.position-1)::int AS photo_index,
    m.alt_text,m.caption, e.visit_date::text AS visit_date
    ${eligibility} ORDER BY e.visit_date DESC,m.asset_ref`);
}
async function setStatus(ref, publish, actor) {
  if (typeof ref !== 'string' || !ref || ref.length > 150) return [400,{error:'Invalid photo.'}];
  return db.transaction(async tx => {
    const [staff] = await tx.all("SELECT staff_ref FROM staff_accounts WHERE staff_ref=? AND role_code IN ('admin','editor') AND account_status='active'",[actor]);
    if (!staff) return [403,{error:'An active editor account is required.'}];
    const [asset] = await tx.all(`SELECT m.asset_ref,m.publication_status ${eligibility} AND m.asset_ref=? FOR UPDATE OF m`,[ref]);
    if (!asset) return [409,{error:'Photo is no longer eligible. Check report approval, consent and current version.'}];
    const status=publish?'published':'draft';
    await tx.run('UPDATE media_assets SET publication_status=? WHERE asset_ref=?',[status,ref]);
    await tx.run(`INSERT INTO audit_events(event_ref,actor_ref,action,target_type,target_ref,occurred_at)
      VALUES(?,?,?,'media_asset',?,now())`,[randomUUID(),actor,publish?'publish_photo':'unpublish_photo',ref]);
    return [200,{assetRef:ref,status}];
  });
}
module.exports={list,setStatus};
