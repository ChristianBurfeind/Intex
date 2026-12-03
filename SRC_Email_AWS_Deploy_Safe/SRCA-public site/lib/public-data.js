// Read published CMS content, work items, approved report locations and impact totals from the shared
// database.
const db = require("./db");
// Use the most recent review, including a later rejection or return to pending.
// Field edits must enqueue a new pending review in the same transaction.
const approved = `WITH review_order AS (
  SELECT entry_ref, review_status, reviewer_ref, reviewed_at,
    ${db.postgres ? "version_no," : ""}
    ROW_NUMBER() OVER (PARTITION BY entry_ref ORDER BY review_no DESC) AS position
  FROM entry_reviews
), approved AS (
  SELECT e.entry_ref,e.work_ref,e.visit_date FROM field_entries e
  JOIN review_order r ON r.entry_ref=e.entry_ref AND r.position=1
  WHERE lower(r.review_status)='approved' AND r.reviewer_ref IS NOT NULL AND r.reviewed_at IS NOT NULL
  ${db.postgres ? "AND (r.version_no=e.current_version_no OR (r.version_no IS NULL AND NOT EXISTS (SELECT 1 FROM entry_versions v WHERE v.entry_ref=e.entry_ref AND v.version_no=e.current_version_no)))" : ""}
)`;
const assetPolicy = `lower(m.publication_status)='published'
  AND EXISTS (SELECT 1 FROM asset_consents c WHERE c.asset_ref=m.asset_ref)
  AND NOT EXISTS (SELECT 1 FROM asset_consents c WHERE c.asset_ref=m.asset_ref AND c.withdrawn_at IS NOT NULL)
  AND EXISTS (SELECT 1 FROM approved a WHERE a.entry_ref=m.entry_ref)` + (db.postgres ? `
  AND (m.asset_type <> 'photo' OR NOT EXISTS (
    SELECT 1 FROM field_entries e JOIN entry_versions v
      ON v.entry_ref=e.entry_ref AND v.version_no=e.current_version_no
    WHERE e.entry_ref=m.entry_ref
  ) OR EXISTS (
    SELECT 1 FROM field_entries e JOIN entry_versions v
      ON v.entry_ref=e.entry_ref AND v.version_no=e.current_version_no
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(v.version_payload->'photos','[]'::jsonb)) ph
    WHERE e.entry_ref=m.entry_ref AND ph->>'storageKey'=m.storage_key
  ))` : '');
async function workList(before) {
    return db.all(approved +
        `, totals AS (
    SELECT a.work_ref, count(*) AS entries, sum(p.people_served) AS people,
      max(a.visit_date) AS as_of FROM approved a LEFT JOIN people_counts p ON p.entry_ref=a.entry_ref
    ${before ? "WHERE a.visit_date < ?" : ""} GROUP BY a.work_ref
  ), measurements AS (
    SELECT a.work_ref,b.employees,b.reporting_month,ROW_NUMBER() OVER
      (PARTITION BY a.work_ref ORDER BY b.reporting_month DESC,a.visit_date DESC,a.entry_ref DESC) AS position
    FROM approved a JOIN business_measurements b ON a.entry_ref=b.entry_ref
    ${before ? "WHERE a.visit_date < ?" : ""}
  )
  SELECT w.*,p.name AS pillar_name, b.work_ref AS business_ref,b.operating_cost_note,
    t.entries,t.people,t.as_of,m.employees,m.reporting_month,
    CASE WHEN t.entries>0 THEN l.public_latitude END AS lat,
    CASE WHEN t.entries>0 THEN l.public_longitude END AS lon
  FROM work_items w JOIN pillars p ON p.pillar_code=w.pillar_code
  LEFT JOIN businesses b ON b.work_ref=w.work_ref
  LEFT JOIN totals t ON t.work_ref=w.work_ref
  LEFT JOIN measurements m ON m.work_ref=w.work_ref AND m.position=1
  LEFT JOIN public_locations l ON l.work_ref=w.work_ref AND l.approved_at IS NOT NULL
  WHERE lower(w.status) IN ('published','active','completed') ORDER BY w.name`, before ? [before, before] : []);
}
// Map categories come from the accepted baseline of approved field reports.
// The standalone SQLite demo has no entry_versions table; its markers remain
// available under All categories rather than guessing their classifications.
async function mapWorkList(before) {
    const items = await workList(before);
    if (!db.postgres)
        return items;
    const rows = await db.all(approved + `
        SELECT DISTINCT a.work_ref, v.version_payload->>'category' AS category
        FROM approved a
        JOIN field_entries e ON e.entry_ref = a.entry_ref
        JOIN entry_versions v
          ON v.entry_ref = a.entry_ref AND v.version_no = e.current_version_no
        WHERE v.version_payload->>'category' IS NOT NULL
        ${before ? "AND a.visit_date < ?" : ""}`, before ? [before] : []);
    const categoriesByWork = new Map();
    for (const row of rows) {
        if (!categoriesByWork.has(row.work_ref)) {
            categoriesByWork.set(row.work_ref, []);
        }
        categoriesByWork.get(row.work_ref).push(row.category);
    }
    return items.map(item => ({
        ...item,
        report_categories: categoriesByWork.get(item.work_ref) || [],
    }));
}
// Read media only through the shared approved-data and publication predicates.
async function assets(workRef, before) {
    return db.all(approved +
        ` SELECT m.asset_ref,m.asset_type,m.caption,m.alt_text,m.story_body,e.work_ref
    FROM media_assets m JOIN field_entries e ON e.entry_ref=m.entry_ref JOIN work_items w ON w.work_ref=e.work_ref
    WHERE ` +
        assetPolicy +
        ` AND lower(w.status) IN ('published','active','completed')` +
        (workRef ? " AND w.work_ref=?" : "") +
        (before ? " AND e.visit_date < ?" : "") +
        " ORDER BY e.visit_date DESC,m.asset_ref", [...(workRef ? [workRef] : []), ...(before ? [before] : [])]);
}
// Resolve a public media reference under the same consent and publication conditions.
async function photo(ref) {
    const rows = await db.all(approved +
        ` SELECT m.storage_key, e.client_submission_uuid FROM media_assets m JOIN field_entries e ON e.entry_ref=m.entry_ref
    JOIN work_items w ON w.work_ref=e.work_ref WHERE m.asset_ref=? AND lower(m.asset_type)='photo'
    AND lower(w.status) IN ('published','active','completed') AND ` +
        assetPolicy, [ref]);
    return rows[0];
}
// Calculate public totals through the approved-report query path.
function totals(items) {
    const count = (key) => items.some((w) => w[key] != null)
        ? items.reduce((n, w) => n + Number(w[key] || 0), 0)
        : null;
    const dates = items
        .map((w) => w.as_of)
        .filter(Boolean)
        .sort((a, b) => new Date(b) - new Date(a));
    return {
        people: count("people"),
        entries: count("entries"),
        employees: count("employees"),
        asOf: dates[0],
    };
}
// Read the current published page revision rather than an unpublished draft.
async function publishedPage(slug) {
    const [revision] = await db.all(`SELECT r.* FROM pages p JOIN page_revisions r ON r.slug=p.slug
    AND r.revision_no=p.published_revision_no WHERE p.slug=? AND r.published_at IS NOT NULL AND r.published_by IS NOT NULL`, [slug]);
    if (!revision)
        return { sections: [] };
    const sections = await db.all("SELECT section_key,heading,body FROM page_sections WHERE slug=? AND revision_no=? ORDER BY display_order", [slug,
        revision.revision_no]);
    const media = await db.all(approved +
        ` SELECT m.asset_ref,m.alt_text FROM page_featured_assets f JOIN media_assets m ON m.asset_ref=f.asset_ref
    JOIN field_entries e ON e.entry_ref=m.entry_ref JOIN work_items w ON w.work_ref=e.work_ref
    WHERE f.slug=? AND f.revision_no=? AND lower(w.status) IN ('published','active','completed') AND lower(m.asset_type)='photo' AND ` +
        assetPolicy +
        " ORDER BY f.display_order", [slug, revision.revision_no]);
    return {
        title: revision.title,
        description: revision.search_description,
        sections,
        media,
    };
}
async function lists() {
    const [pillars, types, support] = await Promise.all([
        db.all("SELECT * FROM pillars ORDER BY CASE pillar_code WHEN 'education' THEN 1 WHEN 'basic-needs' THEN 2 WHEN 'basic_needs' THEN 2 WHEN 'job-creation' THEN 3 WHEN 'jobs' THEN 3 ELSE 4 END"),
        db.all("SELECT * FROM inquiry_types ORDER BY label"),
        db.all("SELECT * FROM support_types ORDER BY label"),
    ]);
    return { pillars, types, support };
}
const timeNow = () => new Date().toISOString();
const openWhere = "lower(status)='open' AND deadline>?";
module.exports = {
    workList,
    mapWorkList,
    assets,
    photo,
    totals,
    publishedPage,
    lists,
    timeNow,
    openWhere,
};
