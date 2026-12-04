// Read and save website editor content in the shared Aurora database.
const db = require('../SRCA-public site/lib/db');
const media = require('../SRCA-public site/lib/website-media');
const homeFields = {
    headline: 'home-headline', mission: 'home-mission', education: 'home-education',
    basicNeeds: 'home-basic-needs', jobCreation: 'home-job-creation',
};
const pageTitles = { home: 'Home', about: 'About', 'our-work': 'Our work', 'impact-map': 'Impact map', contact:'Contact', accountability:'Accountability' };
const intros = {
    about: 'Solomon Rise & Care is a local charitable association serving families in the Solomon Islands.',
    'our-work': 'Explore the goals, projects and field results behind each area of our work.',
    'impact-map': 'Explore projects and businesses by island. Select a location on the map or choose a project from the list.',
    contact: 'Contact the association’s office in Honiara.',
    accountability: 'How SRCA funds its work, reviews spending and reports back to supporters.',
};
const photos = ['education-group.webp', 'education-classroom.webp', 'wash-station.webp', 'water-tank-2.webp',
    'home-construction.webp', 'founders.webp', 'office-team.webp', 'job-creation.webp', 'business-classes.webp'];
const photoFields = { photo: 'editor-photo', photoAlt: 'editor-photo-alt' };
const communityPhotoFields = { communityPhoto: 'editor-community-photo', communityPhotoAlt: 'editor-community-photo-alt' };
function pageFields(slug) {
    if (slug === 'home')
        return { ...homeFields, ...photoFields, ...communityPhotoFields };
    if (slug === 'about')
        return { intro: 'editor-intro', history: 'editor-history', ...photoFields };
    if (slug === 'accountability') return {intro:'editor-intro', funding:'editor-funding', oversight:'editor-oversight'};
    return { intro: 'editor-intro' };
}
// Load editable content and its current revision from Aurora.
async function read(tx = db, slug = 'home') {
    const fields = pageFields(slug);
    const rows = await tx.all(`
    SELECT r.revision_no, r.published_at, r.published_by, p.published_revision_no,
           coalesce(jsonb_object_agg(s.section_key, s.body)
             FILTER (WHERE s.section_key IS NOT NULL), '{}'::jsonb) AS sections
    FROM page_revisions r JOIN pages p USING (slug)
    LEFT JOIN page_sections s USING (slug, revision_no)
    WHERE r.slug = ?
    GROUP BY r.revision_no, r.published_at, r.published_by, p.published_revision_no
    ORDER BY r.revision_no DESC
  `, [slug]);
    const [profile] = await tx.all("SELECT mission, history FROM organization_profile WHERE profile_key = 'srca'");
    const pillars = Object.fromEntries((await tx.all('SELECT pillar_code, goal FROM pillars')).map(p => [p.pillar_code,
    p.goal]));
    const defaults = {
        intro: intros[slug], history: profile?.history, photo: '', photoAlt: '', communityPhoto:'', communityPhotoAlt:'',
        funding:'SRCA directs resources toward education and humanitarian support, including school fees, essential supplies, home repairs, water and sanitation, and emergency relief.',
        oversight:'The Lindley family provides the primary funding, supplemented by other donors. SRCA reviews and approves expenditures, keeps cash-based accounts and submits monthly reports to donors and authorities.',
        headline: 'Rising together, caring forever.', mission: profile?.mission ?? '',
        education: pillars.education ?? '', basicNeeds: pillars.basic_needs ?? pillars['basic-needs'] ?? '',
        jobCreation: pillars.jobs ?? pillars['job-creation'] ?? '',
    };
    const copy = row => Object.fromEntries(Object.entries(fields).map(([name, key]) => [name,
        row?.sections[key] ?? defaults[name] ?? '']));
    return {
        photos: Object.hasOwn(fields, 'photo') ? photos : [],
        s3Photos: (Object.hasOwn(fields, 'photo') || Object.hasOwn(fields,'communityPhoto')) && media.configured ? await media.list() : [],
        revision: rows[0]?.revision_no ?? 0, draft: copy(rows[0]),
        published: copy(rows.find(row => row.revision_no === row.published_revision_no)),
        history: rows.filter(row => row.published_at).map(row => ({
            revision: row.revision_no, at: row.published_at, by: row.published_by, content: copy(row),
        })),
    };
}
// Save the website editor revision using the existing authorization and revision checks.
async function save(data, username, publish, json, slug = 'home', staffRef = null) {
    const fields = pageFields(slug);
    // Map the prototype editor to the seeded local identity until shared auth is connected.
    if (!staffRef && username !== 'editor')
        return json(403, { error: 'Sign in as the local demo editor.' });
    const draft = {};
    for (const name of Object.keys(fields)) {
        const optional = ['photo', 'photoAlt', 'communityPhoto', 'communityPhotoAlt', 'history'].includes(name);
        const value = data?.content?.[name] ?? (optional ? '' : null);
        if (['photo','communityPhoto'].includes(name) && value !== '' && !photos.includes(value) && !(media.configured && media.validKey(value)))
            return json(400, { error: 'Choose a photo from the website library.' });
        if (typeof value !== 'string' ||
            (!optional &&
                !value.trim()) ||
            value.trim().length > (name === 'headline' ? 160 : name === 'history' ? 4000 : 600)) {
            return json(400, { error: 'Complete each field within its character limit.' });
        }
        draft[name] = value.trim();
    }
    const result = await db.transaction(async (tx) => {
        const [actor] = await tx.all("SELECT staff_ref FROM staff_accounts WHERE staff_ref = ? AND role_code IN ('admin', 'editor') AND (CAST(? AS text) IS NULL OR account_status = 'active')", [staffRef || 'DEMO-JAMIE',
        staffRef || null]);
        if (!actor)
            return { code: 403, body: { error: 'An authorized staff account is required.' } };
        await tx.run("INSERT INTO pages(slug) VALUES (?) ON CONFLICT DO NOTHING", [slug]);
        await tx.all("SELECT slug FROM pages WHERE slug = ? FOR UPDATE", [slug]);
        const [latest] = await tx.all("SELECT revision_no, title, search_description FROM page_revisions WHERE slug = ? ORDER BY revision_no DESC LIMIT 1", [slug]);
        const previous = latest?.revision_no ?? 0;
        if (previous !== data.revision)
            return {
                code: 409,
                body: { error: 'This page changed since you opened it. Copy your edits, then reload.' }
            };
        const revision = previous + 1;
        const now = new Date().toISOString();
        await tx.run(`INSERT INTO page_revisions
      (slug, revision_no, title, search_description, created_by, created_at, published_by, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [slug,
            revision,
            latest?.title ?? pageTitles[slug],
            latest?.search_description ?? null,
            actor.staff_ref,
            now,
            publish ? actor.staff_ref : null, publish ? now : null]);
        await tx.run(`INSERT INTO page_sections (slug, revision_no, section_key, heading, body, display_order)
      SELECT slug, ?, section_key, heading, body, display_order FROM page_sections
      WHERE slug = ? AND revision_no = ?`, [revision, slug, previous]);
        await tx.run(`INSERT INTO page_featured_assets (slug, revision_no, asset_ref, display_order)
      SELECT slug, ?, asset_ref, display_order FROM page_featured_assets
      WHERE slug = ? AND revision_no = ?`, [revision, slug, previous]);
        for (const [index, [name, key]] of Object.entries(fields).entries()) {
            await tx.run(`INSERT INTO page_sections (slug, revision_no, section_key, body, display_order)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT (slug, revision_no, section_key)
        DO UPDATE SET body = excluded.body`, [slug, revision, key, draft[name], index]);
        }
        if (publish)
            await tx.run("UPDATE pages SET published_revision_no = ? WHERE slug = ?", [revision, slug]);
        return { code: 200, body: await read(tx, slug) };
    });
    return json(result.code, result.body);
}
module.exports = { read, save, photos };
