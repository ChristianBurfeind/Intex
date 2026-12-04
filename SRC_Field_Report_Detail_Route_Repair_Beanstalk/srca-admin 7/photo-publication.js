// Private photo inventory and explicit publication decisions by authorized staff.
const db = require('../SRCA-public site/lib/db');
const { approved } = require('../SRCA-public site/lib/public-data');
const { photoEligibility, noPeople, hasConsent, currentPhoto, legacy } =
    require('../SRCA-public site/lib/photo-publication-policy');
const { randomUUID } = require('node:crypto');
const { photoKey, readPhoto } = require('../SRCA_Field_App/report-revisions');

// Include private, pending, rejected, historical and withdrawn photos. The
// public predicate controls only publishing, not whether staff can see them.
const inventory = approved + ` SELECT m.asset_ref,m.entry_ref,m.publication_status,
    m.storage_key,e.client_submission_uuid,m.alt_text,m.caption,e.visit_date::text AS visit_date,w.name AS work_name,w.work_ref,
    CASE WHEN b.work_ref IS NULL THEN 'Project' ELSE 'Business' END AS work_type,
    COALESCE(r.review_status,'not reviewed') AS review_status,
    (lower(w.status) IN ('published','active','completed')) AS work_public,
    (${currentPhoto}) AS current_photo, (${legacy}) AS legacy_photo,
    (${noPeople}) AS no_people, (${hasConsent}) AS has_consent,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('person',c.person_label,
        'giver',c.consent_giver,'role',c.giver_role,'withdrawn',c.withdrawn_at IS NOT NULL)
        ORDER BY c.consent_no) FROM asset_consents c WHERE c.asset_ref=m.asset_ref),
        '[]'::jsonb) AS consent_records,
    (lower(m.publication_status)='withdrawn' OR EXISTS (SELECT 1 FROM asset_consents c
        WHERE c.asset_ref=m.asset_ref AND c.withdrawn_at IS NOT NULL)) AS withdrawn,
    ((${photoEligibility}) AND lower(w.status) IN ('published','active','completed')) AS eligible
    FROM media_assets m JOIN field_entries e ON e.entry_ref=m.entry_ref
    JOIN work_items w ON w.work_ref=e.work_ref LEFT JOIN businesses b ON b.work_ref=w.work_ref
    LEFT JOIN LATERAL (SELECT review_status FROM entry_reviews r
        WHERE r.entry_ref=e.entry_ref ORDER BY r.review_no DESC LIMIT 1) r ON true
    WHERE m.asset_type='photo'`;
const validRef = ref => typeof ref === 'string' && ref.length > 0 && ref.length <= 150;
async function list() {
    // Do not expose internal storage references in the inventory response.
    const rows = await db.all(inventory + ' ORDER BY w.name,w.work_ref,e.visit_date DESC,m.asset_ref');
    return rows.map(({ storage_key, client_submission_uuid, ...row }) => row);
}

// The preview is resolved by a database asset ID, never an arbitrary S3 key.
async function preview(ref) {
    if (!validRef(ref)) return null;
    const [asset] = await db.all(`SELECT m.storage_key,e.client_submission_uuid
        FROM media_assets m JOIN field_entries e ON e.entry_ref=m.entry_ref
        WHERE m.asset_ref=? AND m.asset_type='photo'`, [ref]);
    if (!asset) return null;
    if (photoKey(asset.storage_key, asset.client_submission_uuid)) {
        return { bytes: await readPhoto(asset.storage_key, asset.client_submission_uuid) };
    }
    // Legacy media uses the existing controlled content-storage reader.
    return { legacyKey: asset.storage_key };
}

// Apply an explicit publication decision under staff authorization and record the audit event.
async function setStatus(ref, action, actor) {
    if (!validRef(ref) || !['publish','unpublish','withdraw'].includes(action)) {
        return [400, { error: 'Invalid photo or publication action.' }];
    }
    return db.transaction(async tx => {
        const [staff] = await tx.all(`SELECT staff_ref FROM staff_accounts WHERE staff_ref=?
            AND role_code IN ('admin','editor') AND account_status='active'`, [actor]);
        if (!staff) return [403, { error: 'An active editor account is required.' }];
        const [entry] = await tx.all(`SELECT e.client_submission_uuid FROM media_assets m
            JOIN field_entries e ON e.entry_ref=m.entry_ref
            WHERE m.asset_ref=? AND m.asset_type='photo'`, [ref]);
        if (!entry) return [404, { error: 'Photo unavailable.' }];
        // Serialize against report edits, conflict resolution and review.
        await tx.all('SELECT pg_advisory_xact_lock(hashtext(?))', [entry.client_submission_uuid]);
        const [asset] = await tx.all(inventory + ' AND m.asset_ref=?', [ref]);
        if (!asset) return [404, { error: 'Photo unavailable.' }];
        if (action === 'publish' && !asset.eligible) {
            return [409, { error: 'Photo is not eligible for publication. Check current report approval, consent and project visibility.' }];
        }
        // Verify the actual stored bytes before publishing, inside the existing report lock.
        // Legacy content references are checked by the same controlled storage rules.
        if (action === 'publish') {
            try {
                if (photoKey(asset.storage_key, asset.client_submission_uuid)) {
                    const bytes = await readPhoto(asset.storage_key, asset.client_submission_uuid);
                    if (!bytes.length) return [409, { error: 'Photo is empty.' }];
                } else {
                    await require('../SRCA-public site/lib/photo-storage-check')(asset.storage_key);
                }
            } catch (error) {
                if (error.status === 404 || error.code === 'ENOENT' || error.name === 'NoSuchKey')
                    return [409, { error: 'Photo is unavailable and cannot be published.' }];
                throw error;
            }
        }
        // A withdrawal blocks future publication of this asset, even when
        // ordinary unpublish is clicked or a report is edited/reapproved.
        // Retain the original consent evidence; do not claim every person withdrew.
        const status = action === 'withdraw' || asset.withdrawn ? 'withdrawn'
            : action === 'publish' ? 'published' : 'draft';
        await tx.run('UPDATE media_assets SET publication_status=? WHERE asset_ref=?', [status, ref]);
        const event = { publish: 'publish_photo', unpublish: 'unpublish_photo', withdraw: 'withdraw_photo_consent' }[action];
        await tx.run(`INSERT INTO audit_events(event_ref,actor_ref,action,target_type,target_ref,occurred_at)
            VALUES(?,?,?,'media_asset',?,now())`, [randomUUID(), actor, event, ref]);
        return [200, { assetRef: ref, status }];
    });
}
module.exports = { list, preview, setStatus };
