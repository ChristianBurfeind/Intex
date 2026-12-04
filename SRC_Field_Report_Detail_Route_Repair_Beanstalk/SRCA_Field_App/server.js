// Expose authenticated field APIs for project lookup, private photo storage, submissions and
// corrections.
// Load shared field definitions and consent rules before configuring the server.
const ReportFields = require('./public/report-fields');
const PhotoConsent = require('./public/photo-consent');
require('dotenv').config();
const express = require('express'), crypto = require('crypto'), { Pool } = require('pg'), fs = require('fs');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const app = express();
if (!process.env.DATABASE_URL)
    throw Error('DATABASE_URL required');
// Keep the existing Aurora TLS validation and database search path.
const db = new Pool({
    connectionString: process.env.DATABASE_URL,
    options: '-c search_path=srca,pg_catalog',
    ...(process.env.DB_CA_FILE ? {
        ssl: {
            ca: fs.readFileSync(process.env.DB_CA_FILE, 'utf8'),
            rejectUnauthorized: true
        }
    } : {})
});
const Revisions = require('./report-revisions');
const revisions = Revisions.createService(Revisions.pgAdapter(db));
const s3 = process.env.S3_BUCKET ? new S3Client({}) : null;
const day = 86400000;
const tokenHash = t => crypto.createHash('sha256').update(t).digest('hex');
if (process.env.NODE_ENV === 'production' && require.main === module)
    throw Error('Use the combined app for production.');
app.use((req, res, next) => {
    if (process.env.NODE_ENV === 'production' && !req.cognitoEnabled)
        return res.sendStatus(503);
    next();
});
// Match the deployed Nginx body-size limit; reports can contain five compressed photos.
app.use(express.json({ limit: '5mb' }));
app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});
const route = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
app.get('/api/sign-in-mode', (req, res) => res.json({ cognito: Boolean(req.cognitoEnabled) }));
app.post('/api/sign-out', route(async (req, res) => {
    const token = req.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (token)
        await db.query('DELETE FROM field_app_sessions WHERE token_hash = $1', [tokenHash(token)]);
    res.json({});
}));
// Exchange an authenticated staff web session for the field app token.
app.post('/api/staff-session', route(async (req, res) => {
    if (!req.cognitoEnabled || !req.cognitoStaff)
        return res.sendStatus(401);
    if (req.get('Sec-Fetch-Site') !== 'same-origin')
        return res.sendStatus(403);
    const { staff_ref: staffRef, email, field_app_access: allowed } = req.cognitoStaff;
    if (!allowed)
        return res.sendStatus(403);
    const token = crypto.randomBytes(32).toString('hex');
    const offlineUntil = Date.now() + 365 * day;
    await db.query('INSERT INTO field_app_sessions(token_hash, staff_ref, expires_at) VALUES($1,$2,$3)', [tokenHash(token),
        staffRef,
    new Date(offlineUntil)]);
    return res.json({ token, email, staffRef, offlineUntil });
}));
app.post('/api/login', (req, res, next) => {
    if (req.cognitoEnabled)
        return res.sendStatus(403);
    next();
});
// Demo authentication is available only when the combined Cognito mode is disabled.
app.post('/api/login', route(async (req, res) => {
    const { email, password } = req.body;
    if (!process.env.DEMO_PASSWORD || password !== process.env.DEMO_PASSWORD ||
        !['lani@example.org', 'jamie@example.org'].includes(email)) {
        return res.sendStatus(401);
    }
    const u = (await db.query('SELECT * FROM staff_accounts WHERE email=$1 AND account_status=$2', [email,
        'active'])).rows[0];
    if (!u || (!u.field_app_access && !['admin', 'editor'].includes(u.role_code))) {
        return res.sendStatus(403);
    }
    const token = crypto.randomBytes(32).toString('hex');
    await db.query('INSERT INTO field_app_sessions(token_hash,staff_ref,expires_at) VALUES($1,$2,$3)', [tokenHash(token),
    u.staff_ref,
    new Date(Date.now() + 365 * day)]);
    res.json({ token, email: u.email, staffRef: u.staff_ref, offlineUntil: Date.now() + 365 * day });
}));
// Authorize every field request against the hashed session and active staff account.
const auth = route(async (req, res, next) => {
    const token = req.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!token)
        return res.sendStatus(401);
    const session = (await db.query('SELECT staff_ref AS ref FROM field_app_sessions WHERE token_hash=$1 AND expires_at>now()', [tokenHash(token)])).rows[0];
    if (!session)
        return res.sendStatus(401);
    req.user = (await db.query('SELECT * FROM staff_accounts WHERE staff_ref=$1 AND account_status=$2', [session.ref,
        'active'])).rows[0];
    if (!req.user)
        return res.sendStatus(401);
    next();
});
// Return review status only for records belonging to the requesting worker.
app.post('/api/record-status', auth, route(async (req, res) => {
    if (!req.user.field_app_access)
        return res.sendStatus(403);
    const ids = req.body?.ids;
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => typeof id !== 'string' || !uuid.test(id))) {
        return res.status(400).json({ error: 'Invalid submission IDs' });
    }
    const { rows } = await db.query(`
    SELECT e.client_submission_uuid AS id, r.review_status AS status
    FROM field_entries e
    JOIN LATERAL (SELECT review_status FROM entry_reviews
      WHERE entry_ref = e.entry_ref ORDER BY review_no DESC LIMIT 1) r ON true
    WHERE e.recorded_by = $1 AND e.client_submission_uuid = ANY($2::uuid[])`, [req.user.staff_ref, ids]);
    res.json(rows);
}));
// Provide the authorized worker with active projects and business pilots.
app.get('/api/projects', auth, route(async (req, res) => {
    if (!req.user.field_app_access)
        return res.sendStatus(403);
    const result = await db.query(`
        SELECT w.work_ref AS id,w.name,p.name AS pillar,
            CASE WHEN b.work_ref IS NULL THEN 'Project' ELSE 'Business' END AS type
        FROM work_items w JOIN pillars p USING(pillar_code)
        LEFT JOIN businesses b USING(work_ref)
        WHERE lower(w.status) IN ('active','pilot','published') ORDER BY w.name`);
    res.json(result.rows);
}));
// Workers can only read their own reports, including reports from another device.
const reportRoute = handler => route(async (req, res) => {
    if (!req.user.field_app_access)
        return res.sendStatus(403);
    try {
        await handler(req, res);
    }
    catch (error) {
        if (error.status)
            return res.status(error.status).json({ error: error.message });
        throw error;
    }
});
function reportRef(id) {
    if (!Revisions.uuid.test(id || ''))
        throw Object.assign(Error('Invalid report ID.'), { status: 400 });
    return 'FR-' + id;
}
// Seeded records can have an entry reference other than FR-<UUID>.
async function ownedRef(id, actor) {
    reportRef(id);
    const row = (await db.query('SELECT entry_ref FROM field_entries WHERE client_submission_uuid=$1 AND recorded_by=$2', [id,
        actor])).rows[0];
    if (!row)
        throw Object.assign(Error('Report unavailable.'), { status: 404 });
    return row.entry_ref;
}
// List submitted reports owned by the current worker, including review status.
app.get('/api/my-reports', auth, reportRoute(async (req, res) => {
    res.json(await revisions.list(req.user.staff_ref, true));
}));
// Return the authorized report detail and version history for the selected ID.
app.get('/api/report-detail', auth, reportRoute(async (req, res) => {
    const ref = await ownedRef((req.query?.id ?? new URL(req.originalUrl || req.url, "http://localhost").searchParams.get("id")), req.user.staff_ref);
    res.json(await revisions.detail(ref, req.user.staff_ref, true));
}));
// Stream a private photo only after report ownership and version access are checked.
app.get('/api/report-photo', auth, reportRoute(async (req, res) => {
    const ref = await ownedRef((req.query?.id ?? new URL(req.originalUrl || req.url, "http://localhost").searchParams.get("id")), req.user.staff_ref);
    const version = Number(req.query.version), index = Number(req.query.index);
    if (!Number.isSafeInteger(version) || version < 1 || !Number.isInteger(index) || index < 0 || index > 4) {
        return res.status(400).json({ error: 'Invalid photo reference.' });
    }
    const bytes = await revisions.photo(ref, req.user.staff_ref, true, version, index);
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type('image/jpeg').send(bytes);
}));
// Accept a revision using its edit ID and base version; retain stale edits as conflicts.
app.post('/api/report-edit', auth, reportRoute(async (req, res) => {
    const ref = await ownedRef(req.body?.id, req.user.staff_ref);
    const result = await revisions.edit(ref, req.user.staff_ref, true, req.body);
    res.status(result.conflict ? 409 : 200).json(result);
}));
// Sort JSON keys for deterministic hashes. Do not change the legacy hash algorithm.
function sort(x) {
    return Array.isArray(x) ? x.map(sort) : x && typeof x === 'object' ?
        Object.fromEntries(Object.keys(x).sort().map(k => [k, sort(x[k])])) : x;
}
const hash = x => crypto.createHash('sha256').update(JSON.stringify(sort(x))).digest('hex');
// Validate the complete wire payload before opening a transaction or uploading photos.
app.post('/api/records', auth, route(async (req, res) => {
    if (!req.user.field_app_access)
        return res.sendStatus(403);
    const r = req.body;
    const validDate = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
        !isNaN(Date.parse(x));
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!r || !uuid.test(r.id || '') || !validDate(r.date) ||
        !Number.isFinite(Date.parse(r.savedAt)) || !r.gps ||
        !Number.isFinite(r.gps.latitude) || Math.abs(r.gps.latitude) > 90 ||
        !Number.isFinite(r.gps.longitude) || Math.abs(r.gps.longitude) > 180 ||
        !Array.isArray(r.photos) || r.photos.length > 5 ||
        r.photos.some(p => !PhotoConsent.validate(p, r.reportVersion)) ||
        (r.reportVersion != null && !ReportFields.supportedVersions.includes(r.reportVersion)) ||
        String(r.note || '').length > 500 ||
        ['people', 'employees', 'hours', 'revenue'].some(k => !Number.isFinite(r[k]) || r[k] < 0) ||
        !Number.isSafeInteger(r.people) || !Number.isSafeInteger(r.employees) ||
        r.people > 2147483647 || r.employees > 2147483647 ||
        !['Project visit', 'Activity', 'Business report', 'Business Activity'].includes(r.type)) {
        return res.status(400).json({ error: 'Invalid record' });
    }
    // New-format conflict payloads must also have valid item counts and category data.
    if (r.reportVersion === 4 && r.type === 'Project visit' &&
        (!ReportFields.validate(r.category, r.details, r.reportVersion) ||
            r.people !== (r.details.people ?? 0))) {
        return res.status(400).json({ error: 'Invalid report category or fields' });
    }
    const c = await db.connect();
    try {
        await c.query('BEGIN');
        // Serialize duplicate submissions and retain the original UUID across retries.
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [r.id]);
        const old = (await c.query('SELECT * FROM field_entries WHERE client_submission_uuid=$1', [r.id])).rows[0];
        const digest = hash(r);
        const payload = {
            ...r,
            photos: r.photos.map(({ data, ...p }) => ({
                ...p,
                sha256: hash(data)
            })),
            submissionHash: digest
        };
        if (old) {
            if (old.recorded_by !== req.user.staff_ref) {
                await c.query('ROLLBACK');
                return res.sendStatus(403);
            }
            const versions = (await c.query('SELECT * FROM entry_versions WHERE entry_ref=$1 ORDER BY version_no', [old.entry_ref])).rows;
            const match = versions.find(v => v.version_payload.submissionHash === digest);
            if (match?.version_no === 1 || (match && match.version_no === old.current_version_no)) {
                await c.query('COMMIT');
                return res.json({ id: r.id, status: 'pending review' });
            }
            if (match) {
                const resolved = (await c.query('SELECT resolved_at FROM sync_conflicts WHERE entry_ref=$1 AND right_version_no=$2', [old.entry_ref,
                match.version_no])).rows[0];
                if (resolved?.resolved_at) {
                    await c.query('COMMIT');
                    return res.json({ id: r.id, status: 'sent' });
                }
            }
            if (!match) {
                const n = (versions.at(-1)?.version_no || 0) + 1;
                if (n === 1)
                    throw Error('Existing entry has no baseline version');
                // Preserve incoming photos privately before storing the conflicting version.
                for (let i = 0; i < r.photos.length; i++)
                    await savePhoto(`${r.id}/conflict-${n}-${i}.jpg`, r.photos[i].data);
                payload.photos.forEach((p, i) => p.storageKey = `${r.id}/conflict-${n}-${i}.jpg`);
                const current = old.current_version_no || 1;
                await c.query('INSERT INTO entry_versions VALUES($1,$2,$5,$3,now(),$4)', [old.entry_ref,
                    n,
                req.user.staff_ref,
                    payload,
                    current]);
                await c.query('INSERT INTO sync_conflicts(entry_ref,conflict_no,left_version_no,right_version_no) VALUES($1,$2,$3,$2)', [old.entry_ref,
                    n,
                    current]);
            }
            await c.query('COMMIT');
            return res.status(409).json({
                existing: versions.find(v => v.version_no === (old.current_version_no || 1))?.version_payload,
                incoming: payload
            });
        }
        const work = (await c.query('SELECT w.*,b.work_ref IS NOT NULL AS business FROM work_items w LEFT JOIN businesses b USING(work_ref) WHERE w.work_ref=$1', [r.project])).rows[0];
        if (!work) {
            await c.query('ROLLBACK');
            return res.status(400).json({ error: 'Unknown project' });
        }
        const knownVersion = ReportFields.supportedVersions.includes(r.reportVersion);
        const metrics = work.business || (knownVersion && r.type === 'Business report');
        const allowedTypes = work.business ? ['Business report', 'Business Activity'] :
            ['Project visit', 'Business report'];
        if (knownVersion && (!allowedTypes.includes(r.type) ||
            (r.type === 'Project visit' && (!ReportFields.validate(r.category, r.details, r.reportVersion) ||
                r.people !== (r.details.people ?? 0))))) {
            await c.query('ROLLBACK');
            return res.status(400).json({ error: 'Invalid report category or fields' });
        }
        if ([2,
            3,
            4].includes(r.reportVersion) &&
            !work.business &&
            (!Number.isSafeInteger(r.fieldWorkers) ||
                r.fieldWorkers < 0 ||
                r.fieldWorkers > 2147483647)) {
            await c.query('ROLLBACK');
            return res.status(400).json({ error: 'Invalid field worker count' });
        }
        if (metrics && !/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month || '')) {
            await c.query('ROLLBACK');
            return res.status(400).json({ error: 'Reporting month required' });
        }
        const ref = 'FR-' + r.id;
        await c.query(`INSERT INTO field_entries(entry_ref,client_submission_uuid,work_ref,recorded_by,entry_type,visit_date,latitude,longitude,note,device_saved_at,server_received_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())`, [ref,
            r.id,
            r.project,
            req.user.staff_ref,
            metrics ? 'business_metrics' : 'people_served',
            r.date,
            r.gps.latitude,
            r.gps.longitude,
            r.note,
            r.savedAt]);
        await c.query('INSERT INTO people_counts VALUES($1,$2)', [ref, r.people]);
        if (metrics)
            await c.query('INSERT INTO business_measurements VALUES($1,$2,$3,$4,$5,$6)', [ref,
                r.month + '-01',
                r.employees,
                r.hours,
                r.revenue,
                'SBD']);
        for (let i = 0; i < r.photos.length; i++) {
            const p = r.photos[i], asset = ref + '-P' + (i + 1), key = `${r.id}/${i}.jpg`, bytes = await savePhoto(key, p.data);
            payload.photos[i].storageKey = key;
            await c.query("INSERT INTO media_assets(asset_ref,entry_ref,asset_type,storage_key,publication_status) VALUES($1,$2,'photo',$3,'draft')", [asset,
                ref,
                key]);
            // Store the person and the actual consent giver separately. No-people
            // declarations remain in the immutable version JSON with no consent row.
            let n = 0;
            for (const consent of PhotoConsent.consentRows(p, r.reportVersion)) {
                await c.query(`INSERT INTO asset_consents
                        (asset_ref,consent_no,person_label,consent_giver,giver_role,consent_at)
                        VALUES($1,$2,$3,$4,$5,$6)`, [asset,
                    ++n,
                    consent.person,
                    consent.giver,
                    consent.role,
                    p.consentAt]);
            }
            await c.query("INSERT INTO media_uploads VALUES($1,'complete',$2,$2,now())", [asset, bytes]);
        }
        await c.query('INSERT INTO entry_versions VALUES($1,1,NULL,$2,now(),$3)', [ref, req.user.staff_ref, payload]);
        // A synced report is not automatically approved or published.
        await c.query("INSERT INTO entry_reviews(entry_ref,review_no,review_status,version_no) VALUES($1,1,'pending',1)", [ref]);
        await c.query("INSERT INTO audit_events VALUES($1,$2,'submit','field_entry',$3,now())", [crypto.randomUUID(),
        req.user.staff_ref,
            ref]);
        await c.query('COMMIT');
        res.json({ id: r.id, status: 'pending review' });
    }
    catch (e) {
        await c.query('ROLLBACK');
        throw e;
    }
    finally {
        c.release();
    }
}));
// S3 remains private; local files are only for disposable development environments.
async function savePhoto(key, data) {
    const bytes = Buffer.from(data.split(',')[1], 'base64');
    if (s3) {
        await s3.send(new PutObjectCommand({
            Bucket: process.env.S3_BUCKET,
            Key: key,
            Body: bytes,
            ContentType: 'image/jpeg'
        }));
    }
    else {
        const path = require('path').join(__dirname, 'private-media', key);
        await fs.promises.mkdir(require('path').dirname(path), { recursive: true });
        await fs.promises.writeFile(path, bytes);
    }
    return bytes.length;
}
// Only authorized reviewers may retrieve the existing report payloads.
app.get('/api/review', auth, route(async (req, res) => {
    if (!['admin', 'editor'].includes(req.user.role_code))
        return res.sendStatus(403);
    const result = await db.query(`
        SELECT e.*,r.review_status,s.sync_status,v.version_payload AS report_payload
        FROM field_entries e JOIN field_sync_status s USING(entry_ref)
        LEFT JOIN entry_versions v ON v.entry_ref=e.entry_ref AND v.version_no=e.current_version_no
        JOIN LATERAL (SELECT review_status FROM entry_reviews
            WHERE entry_ref=e.entry_ref ORDER BY review_no DESC LIMIT 1) r ON true
        ORDER BY server_received_at DESC`);
    res.json(result.rows);
}));
app.use(express.static(require('path').join(__dirname, 'public')));
app.use((e, req, res, next) => {
    console.error('[field app]', req.method, req.path, e.stack || e.message);
    if (req.method === 'GET') {
        const forbidden = e.code === '42501';
        return res.status(forbidden ? 403 : 500).json({
            error: forbidden
                ? 'The database account cannot read this report. Ask an administrator to check field report read permissions.'
                : 'Report could not be loaded. Please try again or contact an administrator.'
        });
    }
    res.status(500).json({ error: 'Server could not save record; retry later' });
});
if (require.main === module) {
    app.listen(process.env.PORT || 3000, () => console.log('Field app ready'));
}
module.exports = { app, close: () => db.end() };
