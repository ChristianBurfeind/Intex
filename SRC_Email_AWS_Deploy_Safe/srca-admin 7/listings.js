// Manage project and business listings for the local administrative prototype.
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
function createListings(file, pillars) {
    let entries = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    function save(next) {
        fs.writeFileSync(file + '.tmp', JSON.stringify(next, null, 2), { mode: 0o600 });
        fs.renameSync(file + '.tmp', file);
        entries = next;
    }
    return {
        all: () => entries,
        published: kind => entries.filter(entry => entry.kind === kind && entry.publishedAt),
        add(data, username, json) {
            const { kind, pillar } = data ?? {};
            const name = typeof data?.name === 'string' ? data.name.trim() : '';
            const location = typeof data?.location === 'string' ? data.location.trim() : '';
            const description = typeof data?.description === 'string' ? data.description.trim() : '';
            if (!['businesses', 'projects'].includes(kind) || !pillars.includes(pillar)
                || !name || name.length > 120 || !location || location.length > 120
                || !description || description.length > 2000) {
                return json(400, { error: 'Choose a type and pillar, and complete the name, location, and description.' });
            }
            const entry = {
                id: randomUUID(),
                kind,
                pillar,
                name,
                location,
                description,
                createdBy: username,
                createdAt: new Date().toISOString()
            };
            if (kind === 'businesses') {
                const { employees, startDate, progress } = data;
                const date = new Date(startDate);
                if (!Number.isSafeInteger(employees) || employees < 0 || typeof startDate !== 'string'
                    || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== startDate
                    || typeof progress !== 'string' || !progress.trim() || progress.length > 2000) {
                    return json(400, { error: 'Enter a valid employee count, start date, and progress update.' });
                }
                Object.assign(entry, { employees, startDate, progress: progress.trim() });
            }
            else {
                const { photoUrl = '', photoAlt = '', story = '', results = '' } = data;
                let url;
                try {
                    url = new URL(photoUrl);
                }
                catch { }
                if ([photoUrl, photoAlt, story, results].some(value => typeof value !== 'string' || value.length > 2000)
                    || (photoUrl && (url?.protocol !== 'https:' || !photoAlt.trim() || data.photoConsent !== true))
                    || (story.trim() && data.storyConsent !== true)) {
                    return json(400, { error: 'Photos require an HTTPS URL, alt text, and documented permission. Stories also require permission.' });
                }
                Object.assign(entry, {
                    photoUrl: url?.href || '',
                    photoAlt: photoAlt.trim(),
                    story: story.trim(),
                    results: results.trim(),
                    photoConsent: !!photoUrl, storyConsent: !!story.trim()
                });
            }
            save([entry, ...entries]);
            return json(201, entry);
        },
        publish(id, username, json) {
            const entry = entries.find(item => item.id === id);
            if (!entry)
                return json(404, { error: 'Listing not found.' });
            if (entry.publishedAt)
                return json(200, entry);
            const published = { ...entry, publishedBy: username, publishedAt: new Date().toISOString() };
            save(entries.map(item => item === entry ? published : item));
            return json(200, published);
        }
    };
}
module.exports = { createListings };
