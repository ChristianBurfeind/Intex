// Read and save website editor content in the shared Aurora database.
const db = require('../SRCA-public site/lib/db');
const media = require('../SRCA-public site/lib/website-media');
const homeFields = {
    headline: 'home-headline', mission: 'home-mission', education: 'home-education',
    basicNeeds: 'home-basic-needs', jobCreation: 'home-job-creation',
};
const pageTitles = { home: 'Home', about: 'About', 'our-work': 'Our work', 'impact-map': 'Impact map', contact:'Contact', accountability:'Accountability', businesses:'Our businesses', 'university-projects':'University project board', 'get-involved':'Get involved', inquiry:'Inquiry', privacy:'Privacy' };
const intros = {
    about: 'Solomon Rise & Care is a local charitable association serving families in the Solomon Islands.',
    'our-work': 'Explore the goals, projects and field results behind each area of our work.',
    'impact-map': 'Explore projects and businesses by island. Select a location on the map or choose a project from the list.',
    contact: 'Contact the association’s office in Honiara.',
    accountability: 'How SR&C funds its work, reviews spending and reports back to supporters.',
    businesses:'Local businesses give Solomon Islanders a place to learn a trade, earn an income and prepare to run a business of their own.',
    'university-projects':'Student teams can apply to help solve a problem identified by SR&C.',
    'get-involved':'Choose how you would like to work with families and communities in the Solomon Islands.',
    inquiry:'Tell SR&C how we can help or what information you would like to request.',
    privacy:'How information submitted through this website is used.',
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
    if (slug === 'contact') return {intro:'editor-intro',officeAddress:'editor-office-address',officeEmail:'editor-office-email',officePhone1:'editor-office-phone-1',officePhone2:'editor-office-phone-2'};
    if (slug === 'accountability') return {intro:'editor-intro', funding:'editor-funding', oversight:'editor-oversight'};
    if (slug === 'businesses') return {intro:'editor-intro',businessHeading:'editor-business-heading',businessBody:'editor-business-body',businessNote:'editor-business-note',...photoFields};
    if (slug === 'university-projects') return {intro:'editor-intro',processHeading:'editor-process-heading',processIntro:'editor-process-intro',...photoFields};
    if (slug === 'get-involved') return {intro:'editor-intro'};
    if (slug === 'inquiry') return {intro:'editor-intro',formHeading:'editor-form-heading',formHelp:'editor-form-help'};
    if (slug === 'privacy') return {intro:'editor-intro',privacyContact:'editor-privacy-contact',privacyPhotos:'editor-privacy-photos',privacyCookies:'editor-privacy-cookies'};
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
        intro: intros[slug], officeAddress:'Unit F, Ace Compound\nKukum Highway, Honiara\nPO Box 739',officeEmail:'solomonriseandcare@gmail.com',officePhone1:'+677 715 0132',officePhone2:'+677 756 6868', history: profile?.history, photo: '', photoAlt: '', communityPhoto:'', communityPhotoAlt:'',
        businessHeading:'Building self-reliance through work',businessBody:'SR&C engages local community members in projects that provide both livelihood and service. Practical work and business learning help families build skills and move toward greater self-reliance.',businessNote:'For opportunities to mentor, share expertise or support local livelihoods, get in touch with the association.',
        processHeading:'How projects work',processIntro:'Selected teams receive a private link to submit progress reports. SR&C reviews progress before releasing milestone funding.',
        formHeading:'Send an Inquiry',formHelp:'Fields marked * are required.',
        privacyContact:'SR&C uses your contact details, organization, interests and message to respond and manage your inquiry. Newsletter updates require a separate opt-in. University applications and milestone reports are available to staff who review and administer projects.',
        privacyPhotos:'Staff review field reports before results appear on the site. SR&C seeks permission before publishing personal stories or photos and requires guardian permission for children. Public maps use locations cleared for sharing.',
        privacyCookies:'Forms use a temporary cookie to protect submissions. It expires after two hours.',
        funding:'SR&C directs resources toward education and humanitarian support, including school fees, essential supplies, home repairs, water and sanitation, and emergency relief.',
        oversight:'The Lindley family provides the primary funding, supplemented by other donors. SR&C reviews and approves expenditures, keeps cash-based accounts and submits monthly reports to donors and authorities.',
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
            value.trim().length > (name === 'headline' ? 160 : name === 'history' ? 4000 : 1200)) {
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
