// Contact fields shared by the public website and the staff Website Editor.
// Keep defaults here so an older published revision still renders correctly.
const fields = {
    officeAddress: 'editor-office-address',
    officeEmail: 'editor-office-email',
    officePhone1: 'editor-office-phone-1',
    officePhone2: 'editor-office-phone-2',
    officeHours: 'editor-office-hours',
};
const defaults = {
    officeAddress: 'Unit F, Ace Compound\nKukum Highway, Honiara\nPO Box 739',
    officeEmail: 'solomonriseandcare@gmail.com',
    officePhone1: '+677 715 0132',
    officePhone2: '+677 756 6868',
    officeHours: 'Monday–Friday, 9 AM–5 PM\nSolomon Islands local time',
};

// Map stored editor section keys to the shared contact fields, falling back to existing defaults.
function fromSections(sections) {
    const values = Object.fromEntries(sections.map(row => [row.section_key, row.body]));
    return Object.fromEntries(Object.entries(fields).map(([name, key]) => [
        name, typeof values[key] === 'string' && values[key].trim()
            ? values[key] : defaults[name],
    ]));
}

// Read only the published Contact revision. Drafts and historical revisions
// must never change the shared public footer.
async function publishedOffice(db) {
    const sections = await db.all(`
        SELECT s.section_key, s.body
        FROM pages p
        JOIN page_revisions r ON r.slug = p.slug AND r.revision_no = p.published_revision_no
        JOIN page_sections s ON s.slug = r.slug AND s.revision_no = r.revision_no
        WHERE p.slug = ? AND r.published_at IS NOT NULL AND r.published_by IS NOT NULL
          AND s.section_key IN (?, ?, ?, ?, ?)
    `, ['contact', ...Object.values(fields)]);
    return fromSections(sections);
}

module.exports = { fields, defaults, fromSections, publishedOffice };
