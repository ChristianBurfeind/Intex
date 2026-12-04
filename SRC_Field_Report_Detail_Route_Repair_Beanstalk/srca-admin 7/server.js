// Dispatch administrative routes and enforce staff permissions in the shared application.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createAuth } = require('./auth');
const { renderNavigation } = require('./admin-nav');
const production = process.env.NODE_ENV === 'production';
if (production && require.main === module) {
    throw new Error('Replace prototype staff authentication before production deployment.');
}
const sharedCrm = process.env.DATABASE_URL || process.env.DB_HOST
    ? require('./aurora-inquiries') : null;
const db = process.env.SRCA_DATA || path.join(__dirname, 'contacts.json');
const content = require("./content").createContent(db + ".content.json");
const inquiryAi = sharedCrm ? require('../SRCA-public site/lib/inquiry-ai') : null;
const homeEditor = sharedCrm ? require('./aurora-home') : content;
const websiteMedia = require('../SRCA-public site/lib/website-media');
const fieldReview = sharedCrm ? require('./field-review') : null;
const photoPublication = sharedCrm ? require('./photo-publication') : null;
const auth = production ? null : createAuth(process.env.SRCA_AUTH || db + '.staff.json');
const pillars = ['Education', 'Basic Needs', 'Job Creation'];
const listings = require("./listings").createListings(db + ".listings.json", pillars);
const auroraListings = sharedCrm ? require("./aurora-listings") : null;
const statuses = ['New', 'Contacted', 'In-conversation', 'Partner/Donor', 'Closed'];
const owners = ['Unassigned', 'Malia T.', 'Jonah R.', 'Leah K.'];
const types = ['Inquiry', 'Partner', 'Donor'];
const seed = [
    ['Pacific Education Trust', 'Partner', 'Education', 'In-conversation', 'Malia T.'],
    ['Island Community Fund', 'Donor', 'Job Creation', 'Contacted', 'Jonah R.'],
    ['John Taro', 'Inquiry', 'Basic Needs', 'New', 'Unassigned'],
    ['Green Future Alliance', 'Partner', 'Job Creation', 'Partner/Donor', 'Leah K.'],
    ['Lani Peter', 'Inquiry', 'Education', 'New', 'Unassigned']
];
let contacts = fs.existsSync(db) ? JSON.parse(fs.readFileSync(db)) : seed.map(([name, type, pillar, status, owner], i) => ({
    id: randomUUID(), name, email: 'contact' + (i + 1) + '@example.org', type, pillar, status, owner, notes: [],
    inquiries: type === 'Inquiry' ? [{
        message: 'I would like to learn how to support this program.',
        date: new Date(Date.now() - (i === 2 ? 10 : 1) * 86400000).toISOString()
    }] : []
}));
function save(next) {
    fs.writeFileSync(db + '.tmp', JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(db + '.tmp', db);
    contacts = next;
}
function overdue(contact) {
    if (contact.status !== 'New' || !contact.inquiries.length)
        return false;
    const day = new Date(contact.inquiries[0].date);
    day.setUTCHours(0, 0, 0, 0);
    let businessDays = 0;
    while (businessDays < 5) {
        day.setUTCDate(day.getUTCDate() + 1);
        if (day.getUTCDay() % 6)
            businessDays++;
    }
    return day <= Date.now();
}
async function body(req, limit = 16000) {
    let raw = '';
    for await (const chunk of req) {
        raw += chunk;
        if (raw.length > limit)
            throw new Error('Submission is too large.');
    }
    return JSON.parse(raw);
}
const clean = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
// Quote a value for CSV output using the existing escaping rules.
function csvCell(value) {
    const text = String(value ?? '');
    const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
}
function publicListing({ id, name, location, pillar, description, publishedAt, employees, startDate, progress, photoUrl, photoAlt, story, results }) {
    return {
        id,
        name,
        location,
        pillar,
        description,
        publishedAt,
        employees,
        startDate,
        progress,
        photoUrl,
        photoAlt,
        story,
        results
    };
}
function renderListings(template, kind) {
    const title = kind === 'businesses' ? 'Businesses' : 'Projects';
    const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replaceAll(String.fromCharCode(34), '&quot;');
    const detail = (label, value) => value == null || value === '' ? '' :
        `<h3>${label}</h3><p class="listing-description">${escape(String(value))}</p>`;
    const cards = listings.published(kind).map(entry => `<article class="card details"><h2>${escape(entry.name)}</h2>
    <p><strong>${escape(entry.pillar)}</strong> · ${escape(entry.location)}</p>
    <p class="listing-description">${escape(entry.description)}</p>
    ${kind === 'businesses' ? detail('People employed', entry.employees)
            + detail('Start date', entry.startDate) + detail('Progress toward self-sufficiency', entry.progress)
            : (entry.photoUrl ? `<img class="listing-photo" src="${escape(entry.photoUrl)}" alt="${escape(entry.photoAlt)}" loading="lazy" referrerpolicy="no-referrer">` : '')
            + detail('Success story', entry.story) + detail('Results', entry.results)}</article>`);
    return template.replaceAll('{{title}}', title).replace('{{listings}}', () => cards.length ? cards.join('') : '<p>No ' + kind + ' have been published yet.</p>');
}
const pages = {
    '/': 'index.html',
    '/contact': 'inquiry.html',
    '/inquiry': 'inquiry.html',
    '/admin': 'admin.html',
    '/admin/staff': 'staff.html',
    '/admin/content': 'content.html',
    '/admin/listings': 'listings-admin.html',
    '/listings-admin.js': 'listings-admin.js',
    '/businesses': 'listings-public.html',
    '/projects': 'listings-public.html',
    '/content-editor.js': 'content-editor.js',
    '/staff.js': 'staff.js',
    '/staff-login': 'login.html',
    '/login.js': 'login.js',
    '/app.js': 'app.js',
    '/style.css': 'style.css',
    '/logo.png': 'logo.png',
    '/banner.webp': 'banner.webp'
};
const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.webp': 'image/webp'
};
// Dispatch staff requests and apply the existing access and origin checks.
async function handleAdmin(req, res) {
    if (production && !req.cognitoEnabled) {
        res.writeHead(503);
        return res.end('Staff sign-in is being configured.');
    }
    function json(code, data) {
        res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(data));
    }
    const url = new URL(req.url, 'http://localhost');
    try {
        const route = url.pathname;
        const currentSession = () => req.cognitoEnabled
            ? req.cognitoStaff && {
                role: req.cognitoStaff.role_code,
                username: req.cognitoStaff.email,
                staffRef: req.cognitoStaff.staff_ref,
            }
            : auth.session(req);
        const session = currentSession();
        const canEdit = current => current && (req.cognitoEnabled
            ? ['admin', 'editor'].includes(current.role)
            : current.role === 'editor' && current.username === 'editor');
        // Build the same role-aware navigation on every staff page.
        function staffPage(source) {
            let html = source.toString('utf8').replace('<!-- STAFF_NAV -->', () => renderNavigation(route, url.searchParams.get('view'), session, { review: canEdit(session) }));
            if (route === '/admin/staff' && req.cognitoEnabled) {
                // Cognito remains the authoritative staff-account manager in production.
                html = html.replace(/<main class="lower">[\s\S]*?<\/main>/, '<main><section class="card details"><h2>Staff accounts</h2><p>Production staff accounts are managed by an authorized administrator in AWS Cognito and the shared staff database.</p></section></main>')
                    .replace('<script defer src="/staff.js"></script>', '');
            }
            return html;
        }
        const protectedApi = route === '/api/contacts' || route.startsWith('/api/contacts/');
        const staffApi = route === '/api/staff';
        const reviewApi = route === '/api/admin/field-review';
        const photoApi = route === '/api/admin/public-photos';
        const contentMatch = /^\/api\/admin\/content\/(home|about|our-work|impact-map|contact|accountability|businesses|university-projects|get-involved|inquiry|privacy)(\/publish)?$/.exec(route);
        const contentApi = Boolean(contentMatch);
        const listingAction = /^\/api\/admin\/listings\/([^/]+)\/(publish|archive|restore|edit)$/.exec(route);
        const listingPublish = listingAction && listingAction[2] === 'publish' ? [null,listingAction[1]] : null;
        const listingApi = route === '/api/admin/listings' || Boolean(listingAction);
        const writes = !['GET', 'HEAD'].includes(req.method);
        if (writes &&
            (protectedApi ||
                staffApi ||
                contentApi ||
                listingApi ||
                reviewApi ||
                photoApi ||
                route.startsWith('/api/auth/'))) {
            const origin = req.headers.origin;
            const expectedOrigin = req.cognitoEnabled ? req.cognitoOrigin : 'http://' + req.headers.host;
            if ((origin && origin !== expectedOrigin) || req.headers['sec-fetch-site'] === 'cross-site') {
                return json(403, { error: 'Request origin is not allowed.' });
            }
        }
        const aiRoute = /^\/api\/contacts\/([^/]+)\/ai(?:\/(triage|review|draft|send))?$/.exec(route);
        if (aiRoute) {
            if (!session)
                return json(401, { error: 'Staff sign-in required.' });
            if (!inquiryAi || !canEdit(session) || !session.staffRef)
                return json(403, { error: 'AI assistance requires a signed-in admin or editor on the shared database.' });
            const ref = decodeURIComponent(aiRoute[1]);
            const action = aiRoute[2];
            try {
                if (!action && req.method === 'GET') {
                    return json(200, {
                        record: await inquiryAi.state(ref),
                        choices: await inquiryAi.options(),
                        enabled: inquiryAi.enabled()
                    });
                }
                if (!action || req.method !== 'POST')
                    return json(405, { error: 'Method not supported.' });
                const input = await body(req);
                const current = currentSession();
                if (!canEdit(current) || !current.staffRef)
                    return json(403, { error: 'Editor access required.' });
                if (action === 'triage')
                    await inquiryAi.triage(ref);
                if (action === 'review')
                    await inquiryAi.review(ref, input, current.staffRef);
                if (action === 'draft')
                    return json(200, { draft: await inquiryAi.draft(ref) });
                if (action === 'send')
                    await inquiryAi.send(ref, input, current.staffRef);
                return json(200, { record: await inquiryAi.state(ref) });
            }
            catch (error) {
                if (error.status)
                    return json(error.status, { error: error.message });
                if (error.code === '42P01')
                    return json(503, { error: 'Apply the inquiry AI database migration first.' });
                throw error;
            }
        }
        if (req.method === 'POST' && ['/api/auth/login', '/api/auth/logout'].includes(route)) {
            if (req.cognitoEnabled)
                return json(403, { error: 'Use Cognito staff sign-in.' });
            return await auth.handle(req, res, route, body, json);
        }
        if (route === '/admin/public-photos' && req.method === 'GET') {
            if (!session) {
                res.writeHead(303, { Location: '/staff-login', 'Cache-Control': 'no-store' });
                return res.end();
            }
            if (!canEdit(session)) return json(403, { error: 'Editor access required.' });
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(staffPage(fs.readFileSync(path.join(__dirname, 'public', 'public-photos.html'))));
        }
        // This URL is under /admin so Cognito resolves the staff session before dispatch.
        if (route === '/admin/public-photos.js' && req.method === 'GET') {
            if (!session) return json(401, { error: 'Staff sign-in required.' });
            if (!canEdit(session)) return json(403, { error: 'Editor access required.' });
            res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(fs.readFileSync(path.join(__dirname, 'public', 'public-photos.js')));
        }
        if (photoApi) {
            if (!session) return json(401, { error: 'Staff sign-in required.' });
            if (!canEdit(session) || !session.staffRef) return json(403, { error: 'Editor access required.' });
            if (!photoPublication) return json(503, { error: 'PostgreSQL is required.' });
            try {
                if (req.method === 'GET') {
                    if (url.searchParams.has('asset')) {
                        const asset = await photoPublication.preview(url.searchParams.get('asset'));
                        if (!asset) return json(404, { error: 'Photo unavailable.' });
                        if (asset.bytes) {
                            res.writeHead(200, { 'Content-Type': 'image/jpeg',
                                'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
                            return res.end(asset.bytes);
                        }
                        const legacy = await require('../SRCA-public site/lib/photo-storage-check')(asset.legacyKey, true);
                        res.writeHead(200, { 'Content-Type': legacy.type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
                        return res.end(legacy.bytes);
                    }
                    return json(200, { photos: await photoPublication.list(), readOnly: false });
                }
                if (req.method === 'POST') {
                    const current = currentSession();
                    if (!canEdit(current) || !current.staffRef) return json(403, { error: 'Editor access required.' });
                    const input = await body(req);
                    return json(...await photoPublication.setStatus(input.assetRef, input.action, current.staffRef));
                }
                return json(405, { error: 'Method not supported.' });
            } catch (error) {
                // Missing individual images must not be counted as application outages.
                if (!res.headersSent && (error.status === 404 || error.code === 'ENOENT' || error.name === 'NoSuchKey'))
                    return json(404, { error: 'Photo unavailable.' });
                console.error('[public-photos] Request failed:', error.code || error.name);
                if (res.headersSent) return res.destroy(error);
                return json(error.status || 503, { error: 'Photo request failed. Check storage, database permissions or application logs.' });
            }
        }
        if (route === '/admin/field-review' && req.method === 'GET') {
            if (!session) {
                res.writeHead(303, { Location: '/staff-login', 'Cache-Control': 'no-store' });
                return res.end();
            }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(staffPage(fs.readFileSync(path.join(__dirname, 'public', 'field-review.html'))));
        }
        // Serve the same field definitions and correction form to both staff interfaces.
        const reviewScripts = {
            '/field-review.js': path.join(__dirname, 'public', 'field-review.js'),
            '/report-editor.js': path.join(__dirname, '../SRCA_Field_App/public/report-editor.js'),
            '/report-fields.js': path.join(__dirname, '../SRCA_Field_App/public/report-fields.js')
        };
        if (reviewScripts[route] && req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(fs.readFileSync(reviewScripts[route]));
        }
        if (reviewApi) {
            if (!session)
                return json(401, { error: 'Staff sign-in required.' });
            if (!canEdit(session) || !session.staffRef)
                return json(403, { error: 'Editor access required.' });
            if (!fieldReview)
                return json(503, { error: 'Connect the admin portal to PostgreSQL first.' });
            try {
                if (req.method === 'GET') {
                    const ref = url.searchParams.get('entry');
                    if (!ref)
                        return json(200, await fieldReview.list(session.staffRef, false));
                    if (ref.length > 100)
                        return json(400, { error: 'Invalid report reference.' });
                    if (url.searchParams.has('photo')) {
                        const version = Number(url.searchParams.get('version'));
                        const index = Number(url.searchParams.get('photo'));
                        if (!Number.isSafeInteger(version) ||
                            version < 1 ||
                            !Number.isInteger(index) ||
                            index < 0 ||
                            index > 4) {
                            return json(400, { error: 'Invalid photo reference.' });
                        }
                        const bytes = await fieldReview.photo(ref, session.staffRef, false, version, index);
                        res.writeHead(200, {
                            'Content-Type': 'image/jpeg',
                            'Cache-Control': 'private, no-store',
                            'X-Content-Type-Options': 'nosniff'
                        });
                        return res.end(bytes);
                    }
                    return json(200, await fieldReview.detail(ref, session.staffRef, false));
                }
                if (req.method === 'POST') {
                    const data = await body(req, 64000);
                    const current = currentSession();
                    if (!canEdit(current) || !current.staffRef)
                        return json(403, { error: 'Editor access required.' });
                    if (typeof data.entryRef !== 'string' || !data.entryRef || data.entryRef.length > 100) {
                        return json(400, { error: 'Invalid report reference.' });
                    }
                    if (data.action === 'edit') {
                        const result = await fieldReview.edit(data.entryRef, current.staffRef, false, data);
                        return json(result.conflict ? 409 : 200, result);
                    }
                    if (data.action === 'resolve')
                        return json(200, await fieldReview.resolve(data.entryRef, current.staffRef, data));
                    return json(...await fieldReview.decide(data, current.staffRef));
                }
                return json(405, { error: 'Method not supported.' });
            }
            catch (error) {
                if (error.status)
                    return json(error.status, { error: error.message });
                if (['42703', '42P01'].includes(error.code))
                    return json(503, { error: 'Apply the report revision migration first.' });
                throw error;
            }
        }
        if ((['/admin', '/admin/staff', '/admin/content', '/admin/listings'].includes(route)) && !session) {
            res.writeHead(303, { Location: '/staff-login', 'Cache-Control': 'no-store' });
            return res.end();
        }
        if (route === '/api/public/content/home' && req.method === 'GET')
            return json(200, content.publicContent());
        if (contentApi && !session)
            return json(401, { error: 'Staff sign-in required.' });
        if (req.method === 'GET' && route.startsWith('/editor-photo/')) {
            const name = route.slice('/editor-photo/'.length);
            if (!session || !homeEditor.photos?.includes(name))
                return json(404, { error: 'Photo unavailable.' });
            const photo = fs.readFileSync(path.join(__dirname, '../SRCA-public site/public/photos', name));
            res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store' });
            return res.end(photo);
        }
        if (route === '/api/admin/website-media' && req.method === 'GET') {
            if (!session) return json(401,{error:'Staff sign-in required.'});
            return json(200,{photos:await websiteMedia.list()});
        }
        if (route === '/api/admin/website-media' && req.method === 'POST') {
            const current=currentSession();
            if (!current || !canEdit(current) || !current.staffRef) return json(403,{error:'Editor access required.'});
            const upload=await body(req, 7_000_000);
            return json(200,{key:await websiteMedia.upload(upload)});
        }
        if (route.startsWith('/editor-s3-photo/') && req.method === 'GET') {
            if (!session) return json(401,{error:'Staff sign-in required.'});
            const key=decodeURIComponent(route.slice('/editor-s3-photo/'.length));
            const object=await websiteMedia.get(key);
            res.writeHead(200,{'Content-Type':object.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
            for await (const chunk of object.body) res.write(chunk);
            return res.end();
        }
        if (contentApi && contentMatch[1] !== 'home' && !sharedCrm)
            return json(503, { error: 'Connect PostgreSQL to edit this page.' });
        if (contentApi && !contentMatch[2] && req.method === 'GET') {
            return json(200, {
                ...(await homeEditor.read(undefined, contentMatch[1])), role: session.role,
                readOnly: Boolean(sharedCrm && !canEdit(session))
            });
        }
        const publish = Boolean(contentMatch?.[2]);
        if (contentApi && ((!publish && req.method === 'PUT') || (publish && req.method === 'POST'))) {
            if (session.role === 'viewer')
                return json(403, { error: 'Edit access required.' });
            const data = await body(req);
            const current = currentSession();
            if (!current || current.role === 'viewer')
                return json(403, { error: 'Edit access required.' });
            return await homeEditor.save(data, current.username, publish, json, contentMatch[1], current.staffRef);
        }
        if (listingApi && !session)
            return json(401, { error: 'Staff sign-in required.' });
        if (route === '/api/admin/listings' && req.method === 'GET') {
            if (auroraListings) {
                const result = await auroraListings.catalog();
                return json(200, {...result,role:session.role});
            }
            return json(200, { entries: listings.all(), role: session.role, pillars });
        }
        if (listingApi && (req.method === 'POST' || (listingAction && req.method === 'PUT'))) {
            if (!canEdit(session)) return json(403, {error:'Edit access required.'});
            const current = currentSession();
            if (!current) return json(401, {error:'Staff sign-in required.'});
            const data = listingAction && listingAction[2] !== 'edit' ? null : await body(req);
            if (auroraListings) {
                try {
                    const result = await auroraListings.mutate(listingAction?.[1],listingAction?.[2] || 'create',data);
                    return json(listingAction ? 200 : 201,result);
                } catch (error) {
                    if (error.status) return json(error.status,{error:error.message});
                    console.error('Work catalog update failed',error);
                    return json(500,{error:'Unable to save this record. Check database permissions and logs.'});
                }
            }
            if (listingAction && listingAction[2] !== 'publish') return json(501,{error:'Editing and archiving require the shared database.'});
            return listingPublish ? listings.publish(listingPublish[1],current.username,json) : listings.add(data,current.username,json);
        }
        if (req.method === 'GET' && ['/api/public/businesses', '/api/public/projects'].includes(route)) {
            return json(200, listings.published(route.split('/').at(-1)).map(publicListing));
        }
        if (staffApi && req.cognitoEnabled)
            return json(403, { error: 'Manage Cognito staff accounts in AWS.' });
        if (staffApi && !session)
            return json(401, { error: 'Staff sign-in required.' });
        if ((staffApi || route === '/admin/staff') && session.role !== 'admin') {
            return json(403, { error: 'Only admins can manage staff.' });
        }
        if (staffApi && req.method === 'GET')
            return json(200, { staff: auth.listStaff(), username: session.username });
        if (staffApi && req.method === 'PATCH') {
            const data = await body(req);
            const current = currentSession();
            if (current?.role !== 'admin')
                return json(403, { error: 'Only admins can manage staff.' });
            return auth.updateStaff(current, data, json);
        }
        if (protectedApi && !session)
            return json(401, { error: 'Staff sign-in required.' });
        // Shared CRM writes are deliberately limited to authorized staff edits of
        // existing inquiries. Public creation still uses the public form router.
        if (sharedCrm && writes && (protectedApi || route === '/api/inquiry')) {
            const inquiryMatch = /^\/api\/contacts\/([^/]+)$/.exec(route);
            if (!canEdit(session) || !session.staffRef)
                return json(403, { error: 'Editor access required.' });
            if (req.method !== 'PATCH' || !inquiryMatch) {
                return json(405, { error: 'Use the public website to submit a new inquiry.' });
            }
            const data = await body(req);
            const current = currentSession();
            if (!canEdit(current) || !current.staffRef)
                return json(403, { error: 'Editor access required.' });
            try {
                return json(200, await sharedCrm.updateInquiry(decodeURIComponent(inquiryMatch[1]), data, current.staffRef));
            }
            catch (error) {
                if (error.status)
                    return json(error.status, { error: error.message });
                if (error.code === '42703')
                    return json(503, { error: 'Apply the inquiry details database migration first.' });
                throw error;
            }
        }
        if (protectedApi && writes && session.role === 'viewer')
            return json(403, { error: 'Viewer access is read-only.' });
        if (req.method === 'GET' && Object.hasOwn(pages, url.pathname)) {
            const file = pages[url.pathname];
            res.writeHead(200, { 'Content-Type': mime[path.extname(file)], 'Cache-Control': 'no-store' });
            const source = fs.readFileSync(path.join(__dirname, 'public', file));
            if (file === 'listings-public.html')
                return res.end(renderListings(source.toString('utf8'), route.slice(1)));
            if (route === '/admin' || route.startsWith('/admin/'))
                return res.end(staffPage(source));
            return res.end(route === '/' ? content.render(source.toString('utf8')) : source);
        }
        if (req.method === 'GET' && route === '/api/contacts/export') {
            if (session.role !== 'admin')
                return json(403, { error: 'Only admins can export contacts.' });
            const columns = ['name', 'email', 'type', 'pillar', 'status', 'owner'];
            const entries = sharedCrm ? await sharedCrm.listInquiries() : contacts;
            const rows = [columns, ...entries.map(contact => columns.map(column => contact[column]))];
            res.writeHead(200, {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': 'attachment; filename="srca-contacts.csv"',
                'Cache-Control': 'no-store'
            });
            return res.end(rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n');
        }
        if (req.method === 'GET' && url.pathname === '/api/contacts') {
            if (sharedCrm) {
                const entries = await sharedCrm.listInquiries();
                const values = key => [...new Set(entries.map(contact => contact[key]))].sort();
                return json(200, {
                    contacts: entries, pillars: values('pillar'),
                    owners: values('owner'), types: values('type'), role: session.role,
                    statuses: sharedCrm.statuses, shared: true, choices: await sharedCrm.choices(),
                    readOnly: !canEdit(session) || !session.staffRef,
                    aiAccess: canEdit(session) && Boolean(session.staffRef)
                });
            }
            return json(200, {
                contacts: contacts.map(c => ({
                    ...c,
                    overdue: overdue(c)
                })),
                pillars,
                statuses,
                owners,
                types,
                role: session.role
            });
        }
        if (req.method === 'POST' && ['/api/inquiry', '/api/contacts'].includes(url.pathname)) {
            const data = await body(req);
            const inquiry = url.pathname === '/api/inquiry';
            const current = currentSession();
            if (!inquiry && (!current || current.role === 'viewer'))
                return json(403, { error: 'Edit access required.' });
            const name = clean(data.name, 120);
            const email = clean(data.email, 254).toLowerCase();
            const message = clean(data.message, 3000);
            const type = inquiry ? 'Inquiry' : data.type;
            if (!name ||
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
                !pillars.includes(data.pillar) ||
                !types.includes(type) ||
                (inquiry &&
                    !message)) {
                return json(400, { error: 'Enter a name, valid email, pillar, and all required fields.' });
            }
            const next = structuredClone(contacts);
            const existing = next.find(c => c.email === email);
            if (existing && !inquiry)
                return json(409, { error: 'A contact already uses this email.' });
            const contact = existing || {
                id: randomUUID(),
                name,
                email,
                type,
                pillar: data.pillar,
                status: 'New',
                owner: 'Unassigned',
                notes: [],
                inquiries: []
            };
            if (inquiry) {
                contact.inquiries.unshift({ message, pillar: data.pillar, date: new Date().toISOString() });
                contact.status = 'New';
            }
            if (!existing)
                next.unshift(contact);
            save(next);
            return json(201, { id: contact.id });
        }
        const match = /^\/api\/contacts\/([a-f0-9-]+)$/.exec(url.pathname);
        if (req.method === 'PATCH' && match) {
            const data = await body(req);
            const current = currentSession();
            if (!current || current.role === 'viewer')
                return json(403, { error: 'Edit access required.' });
            const next = structuredClone(contacts);
            const contact = next.find(c => c.id === match[1]);
            if (!contact)
                return json(404, { error: 'Contact not found.' });
            if ('owner' in data || 'status' in data) {
                if (!owners.includes(data.owner) || !statuses.includes(data.status))
                    return json(400, { error: 'Choose a valid owner and status.' });
                contact.owner = data.owner;
                contact.status = data.status;
            }
            if ('note' in data) {
                const note = clean(data.note, 1500);
                if (!note)
                    return json(400, { error: 'Enter a note.' });
                contact.notes.unshift({ text: note, date: new Date().toISOString() });
            }
            if ('personName' in data) {
                const name = clean(data.personName, 120);
                const email = clean(data.personEmail, 254).toLowerCase();
                const position = clean(data.personPosition, 100);
                if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    return json(400, { error: 'Enter a name and valid email for the additional contact.' });
                }
                const people = contact.additionalContacts ??= [];
                if (contact.email === email || people.some(person => person.email === email)) {
                    return json(409, { error: 'That email is already on this record.' });
                }
                people.push({ name, email, position });
            }
            save(next);
            return json(200, { id: contact.id });
        }
        return json(404, { error: 'Page not found.' });
    }
    catch (error) {
        if (error instanceof SyntaxError || error.message === 'Submission is too large.')
            return json(400, { error: 'Invalid submission.' });
        console.error(error);
        return json(500, { error: 'Could not save changes. Try again.' });
    }
}
if (require.main === module) {
    http.createServer(handleAdmin).listen(process.env.PORT || 3000, '127.0.0.1', function() {
        console.log('SR&C prototype: http://localhost:' + this.address().port);
    });
}
module.exports = { handleAdmin };
