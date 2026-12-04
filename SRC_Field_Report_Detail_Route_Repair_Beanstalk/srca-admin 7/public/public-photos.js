'use strict';
// Load the private inventory and render grouped, independently actionable photos.
const list = document.getElementById('photo-list');
const status = document.getElementById('photo-status');
const type = document.getElementById('photo-type');
const filter = document.getElementById('photo-filter');
const search = document.getElementById('photo-search');
const refresh = document.getElementById('photo-refresh');
let photos = [];
let busy = false;

// Fetch the staff photo API with a timeout and surface failures instead of leaving the loading state indefinitely.
async function request(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
        const res = await fetch(url, {
            credentials: 'same-origin', cache: 'no-store', signal: controller.signal, ...options
        });
        let data;
        try { data = await res.json(); }
        catch { throw Error('The server did not return photo data. Sign in again or check application logs.'); }
        if (!res.ok) throw Error(data.error || `Photo request failed (${res.status}).`);
        return data;
    } finally { clearTimeout(timer); }
}
// Create a DOM element and populate text through DOM properties rather than HTML interpolation.
function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
}
function isPublic(photo) {
    return photo.eligible && photo.publication_status === 'published';
}
function reason(photo) {
    if (photo.withdrawn) return 'Consent withdrawn — cannot be published';
    if (!photo.current_photo && !photo.legacy_photo) return 'Historical report version — private';
    if (!photo.work_public) return 'Project or business is not public';
    if (!photo.has_consent && !photo.no_people) return 'Missing publication consent or no-people declaration';
    if (!photo.eligible) return 'Awaiting approval of the current report version';
    return isPublic(photo) ? 'Published on public website' : 'Private — ready for publication review';
}
async function change(photo, action) {
    if (busy) return;
    if (action === 'publish' && !window.confirm('Confirm that this photo has appropriate consent for public use, or contains no people, and is safe to share on the public website.')) return;
    if (action === 'withdraw' && !window.confirm('Record consent withdrawal for this photo? It will be removed from public access and cannot be republished through this screen. The private record is retained.')) return;
    busy = true;
    render();
    status.textContent = 'Saving publication decision...';
    try {
        await request('/api/admin/public-photos', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ assetRef: photo.asset_ref, action })
        });
        await load(true);
    } catch (error) {
        status.textContent = error.name === 'AbortError' ? 'Save timed out. Refresh before trying again.' : error.message;
    } finally {
        busy = false;
        render();
    }
}
function actionButton(photo, action, label) {
    const button = node('button', label);
    button.type = 'button';
    button.disabled = busy;
    button.addEventListener('click', () => change(photo, action));
    return button;
}
function card(photo) {
    const article = node('article', undefined, 'approval-card');
    const img = node('img');
    img.src = `/api/admin/public-photos?asset=${encodeURIComponent(photo.asset_ref)}`;
    img.alt = photo.alt_text || 'Private field report photograph';
    img.loading = 'lazy';
    // Require a successfully decoded preview before enabling publication.
    let publishButton;
    img.addEventListener('load', () => {
        if (publishButton) publishButton.disabled = busy;
        state.textContent = reason(photo);
    });
    img.addEventListener('error', () => {
        if (publishButton) publishButton.disabled = true;
        state.textContent = photo.withdrawn ? reason(photo) : 'Photo unavailable — publication disabled';
        img.replaceWith(node('p', 'Photo preview unavailable. The private record is retained.', 'photo-preview-error'));
    });
    const state = node('p', reason(photo), 'photo-state');
    const consent = photo.no_people ? 'No people declared' : photo.has_consent ? 'Consent record present' : 'No consent record';
    const report = node('a', 'Open field report');
    report.href = `/admin/field-review?entry=${encodeURIComponent(photo.entry_ref)}`;
    const actions = node('div', undefined, 'photo-actions');
    if (photo.eligible && !isPublic(photo)) {
        publishButton = actionButton(photo, 'publish', 'Approve for public website');
        publishButton.disabled = true;
        state.textContent = 'Waiting for photo preview';
        actions.append(publishButton);
    }
    if (photo.publication_status === 'published') actions.append(actionButton(photo, 'unpublish', 'Remove from public website'));
    if (!photo.withdrawn) actions.append(actionButton(photo, 'withdraw', 'Record consent withdrawal'));
    article.append(img, state, node('p', `Visit: ${photo.visit_date || 'Not recorded'}`),
        node('p', `Report: ${photo.review_status} · ${consent}`));
    if (photo.consent_records?.length) {
        const details = node('details');
        details.append(node('summary', 'View private consent details'));
        for (const record of photo.consent_records) {
            details.append(node('p', `${record.person} — ${record.giver} (${record.role})${record.withdrawn ? ' · Withdrawn' : ''}`));
        }
        article.append(details);
    }
    article.append(report, actions);
    return article;
}
function render() {
    const groups = new Map();
    const text = search.value.trim().toLowerCase();
    for (const photo of photos) {
        if (type.value !== 'all' && type.value !== photo.work_type) continue;
        if (text && !photo.work_name.toLowerCase().includes(text)) continue;
        if (filter.value === 'eligible' && (!photo.eligible || isPublic(photo))) continue;
        if (filter.value === 'public' && !isPublic(photo)) continue;
        if (filter.value === 'private' && (isPublic(photo) || photo.withdrawn)) continue;
        if (filter.value === 'withdrawn' && !photo.withdrawn) continue;
        if (!groups.has(photo.work_ref)) groups.set(photo.work_ref, []);
        groups.get(photo.work_ref).push(photo);
    }
    list.replaceChildren();
    for (const group of groups.values()) {
        const first = group[0];
        const section = node('section', undefined, 'photo-work-group');
        const heading = node('h3', `${first.work_type}: ${first.work_name}`);
        const grid = node('div', undefined, 'approval-grid');
        for (const photo of group) grid.append(card(photo));
        section.append(heading, node('p', `${group.length} photo(s) · ${group.filter(isPublic).length} public`), grid);
        list.append(section);
    }
    if (!groups.size) list.append(node('p', 'No photos match these filters.'));
}
async function load(alreadyBusy = false) {
    if (busy && !alreadyBusy) return;
    busy = true;
    refresh.disabled = true;
    status.textContent = 'Loading photos...';
    try {
        const data = await request('/api/admin/public-photos');
        if (!Array.isArray(data.photos)) throw Error('Unexpected photo data.');
        photos = data.photos;
        status.textContent = `${photos.length} stored photo(s) · ${photos.filter(isPublic).length} public`;
    } catch (error) {
        photos = [];
        status.textContent = error.name === 'AbortError'
            ? 'Photo loading timed out. Use Refresh photos to try again.' : `Unable to load photos: ${error.message}`;
    } finally {
        if (!alreadyBusy) busy = false;
        refresh.disabled = false;
        render();
    }
}
for (const input of [type, filter, search]) input.addEventListener('input', render);
refresh.addEventListener('click', () => load());
load();
