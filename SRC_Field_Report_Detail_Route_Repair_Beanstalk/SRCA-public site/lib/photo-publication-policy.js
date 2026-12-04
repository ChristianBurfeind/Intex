// Shared SQL predicates for the private approval inventory and public media.
// Callers provide the media_assets alias m and the approved-report CTE.
const hasConsent = `EXISTS (
    SELECT 1 FROM asset_consents c WHERE c.asset_ref=m.asset_ref
)`;
const notWithdrawn = `lower(m.publication_status)<>'withdrawn'
    AND NOT EXISTS (SELECT 1 FROM asset_consents c
        WHERE c.asset_ref=m.asset_ref AND c.withdrawn_at IS NOT NULL)`;

// Use only the immutable current report payload, never a client declaration
// sent to the publication endpoint. Guard array expansion for legacy JSON.
const currentVersion = `FROM field_entries e JOIN entry_versions v
    ON v.entry_ref=e.entry_ref AND v.version_no=e.current_version_no`;
const matchingPhoto = `${currentVersion}
    CROSS JOIN LATERAL jsonb_array_elements(CASE
        WHEN jsonb_typeof(v.version_payload->'photos')='array'
        THEN v.version_payload->'photos' ELSE '[]'::jsonb END) AS ph(photo)
    WHERE e.entry_ref=m.entry_ref AND ph.photo->>'storageKey'=m.storage_key`;
const currentPhoto = `EXISTS (SELECT 1 ${matchingPhoto})`;
const legacy = `NOT EXISTS (SELECT 1 FROM entry_versions v WHERE v.entry_ref=m.entry_ref)`;
const noPeople = `EXISTS (SELECT 1 ${matchingPhoto}
    AND v.version_payload->>'reportVersion'='4'
    AND ph.photo->>'consentMode'='no-people'
    AND ph.photo->'confirmed'='true'::jsonb
    AND ph.photo->'consentEntries'='[]'::jsonb
    AND COALESCE(ph.photo->>'consentAt','')<>''
    AND ph.photo->>'policyVersion'='draft-2026-12-03')
    AND NOT (${hasConsent})`;

// A legacy photo with existing consent retains its previous eligibility.
// New photos require membership in the current version; withdrawn photos
// always fail, even if the report is subsequently edited or reapproved.
const photoEligibility = `${notWithdrawn}
    AND EXISTS (SELECT 1 FROM approved a WHERE a.entry_ref=m.entry_ref)
    AND ((${legacy} AND ${hasConsent}) OR
         (${currentPhoto} AND (${hasConsent} OR (${noPeople}))))`;
module.exports = { hasConsent, notWithdrawn, currentPhoto, legacy, noPeople, photoEligibility };
