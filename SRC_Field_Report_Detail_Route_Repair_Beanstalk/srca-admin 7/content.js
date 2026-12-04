// Maintain the local prototype content drafts, published values and revision history.
const fs = require('node:fs');
const defaults = {
    headline: 'Stronger communities across the Solomon Islands',
    mission: 'We support education, basic needs, and local jobs.',
    education: 'Expand learning opportunities for children, youth, and communities.',
    basicNeeds: 'Improve access to essentials such as clean water and shelter.',
    jobCreation: 'Support local jobs and help small businesses grow.'
};
const fields = Object.keys(defaults);
const escapeHtml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function createContent(file) {
    let state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {
        published: defaults, draft: defaults, revision: 0, history: []
    };
    return {
        render(template) {
            return template.replace(/\{\{(headline|mission|education|basicNeeds|jobCreation)\}\}/g, (_, field) => escapeHtml(state.published[field]));
        },
        publicContent() { return state.published; },
        read() { return state; },
        save(data, username, publish, json) {
            if (data?.revision !== state.revision) {
                return json(409, { error: 'This page changed since you opened it. Copy your edits, then reload.' });
            }
            const draft = {};
            for (const field of fields) {
                const value = data.content?.[field];
                if (typeof value !== 'string' ||
                    !value.trim() ||
                    value.trim().length > (field === 'headline' ? 160 : 600)) {
                    return json(400, { error: 'Complete each field within its character limit.' });
                }
                draft[field] = value.trim();
            }
            const next = { ...state, draft, revision: state.revision + 1 };
            if (publish) {
                next.published = draft;
                next.history = [{
                    revision: next.revision,
                    by: username,
                    at: new Date().toISOString(),
                    content: draft
                },
                ...state.history];
            }
            fs.writeFileSync(file + '.tmp', JSON.stringify(next, null, 2), { mode: 0o600 });
            fs.renameSync(file + '.tmp', file);
            state = next;
            return json(200, state);
        }
    };
}
module.exports = { createContent };
