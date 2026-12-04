// Manage immutable report versions, authorized reads, idempotent corrections, conflict resolution and
// version-specific review.
// Shared report history and correction workflow for the field and admin APIs.
// All writes use the same advisory lock as the original upload endpoint.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const ReportFields = require('./public/report-fields');
const PhotoConsent = require('./public/photo-consent');
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const fields = ['date', 'note', 'gps', 'people', 'employees', 'hours', 'revenue',
    'month', 'fieldWorkers', 'category', 'details'];
const whole = n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647;
const nonnegative = n => Number.isFinite(n) && n >= 0;
const dateOnly = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fault = (status, message) => Object.assign(new Error(message), { status });
const json = value => typeof value === 'string' ? JSON.parse(value) : value;
// Do not accept a replacement photo, project, report type, author, or internal
// version identifier from a correction form. Preserve original consent evidence.
function corrected(base, changes) {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes) ||
        Object.keys(changes).some(key => !fields.includes(key)) ||
        Buffer.byteLength(JSON.stringify(changes), 'utf8') > 64000) {
        throw fault(400, 'Invalid correction fields.');
    }
    const next = { ...base, ...changes };
    // Old reports sometimes omitted an optional note.
    next.note ??= '';
    if (changes.details && (Array.isArray(changes.details) || typeof changes.details !== 'object'))
        throw fault(400, 'Invalid category details.');
    delete next.submissionHash;
    delete next.editRequestId;
    delete next.editRequestHash;
    delete next.resolution;
    // GPS is never silently recaptured. Corrections are labeled separately.
    if (Object.hasOwn(changes, 'gps') && (!changes.gps || typeof changes.gps !== 'object'))
        throw fault(400, 'Invalid location.');
    if (changes.gps) {
        if (changes.gps.latitude === base.gps?.latitude && changes.gps.longitude === base.gps?.longitude) {
            next.gps = base.gps;
        }
        else {
            next.gps = {
                latitude: changes.gps.latitude, longitude: changes.gps.longitude,
                corrected: true
            };
        }
    }
    if (next.type === 'Project visit' && ReportFields.supportedVersions.includes(next.reportVersion)) {
        next.people = next.details?.people ?? 0;
    }
    return next;
}
function validate(payload, work) {
    const r = payload;
    if (!r || !uuid.test(r.id || '') || !dateOnly(r.date) ||
        typeof r.note !== 'string' || r.note.length > 500 || !r.gps ||
        !Number.isFinite(r.gps.latitude) || Math.abs(r.gps.latitude) > 90 ||
        !Number.isFinite(r.gps.longitude) || Math.abs(r.gps.longitude) > 180 ||
        !whole(r.people) || !whole(r.employees) || !nonnegative(r.hours) ||
        !nonnegative(r.revenue) || !Array.isArray(r.photos) || r.photos.length > 5 ||
        !['Project visit', 'Activity', 'Business report', 'Business Activity'].includes(r.type)) {
        throw fault(400, 'Check the date, location, counts and notes.');
    }
    const known = ReportFields.supportedVersions.includes(r.reportVersion);
    if (r.reportVersion != null && !known)
        throw fault(400, 'Unknown report format.');
    const allowed = work.business ? ['Business report', 'Business Activity'] : ['Project visit', 'Business report'];
    if (known && (!allowed.includes(r.type) || (r.type === 'Project visit' &&
        (!ReportFields.validate(r.category, r.details, r.reportVersion) || r.people !== (r.details.people ?? 0))))) {
        throw fault(400, 'Complete the required category fields.');
    }
    if ([2, 3, 4].includes(r.reportVersion) && !work.business && !whole(r.fieldWorkers)) {
        throw fault(400, 'Enter a valid number of field workers.');
    }
    const metrics = work.business || (known && r.type === 'Business report');
    if (metrics && !/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month || '')) {
        throw fault(400, 'Enter the reporting month.');
    }
    return metrics;
}
// Images are resolved from an authorized stored version, never from a caller's
// arbitrary bucket/key. The field app uses the same private bucket as uploads.
function photoKey(key, id) {
    return uuid.test(id || '') && typeof key === 'string' && key.startsWith(id + '/') &&
        /^(?:[0-4]|conflict-[1-9]\d*-[0-4])\.jpg$/.test(key.slice(id.length + 1));
}
// Retrieve private photo data through the configured storage client.
async function readPhoto(key, id) {
    if (!photoKey(key, id))
        throw fault(404, 'Photo unavailable.');
    if (process.env.S3_BUCKET) {
        const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
        const client = new S3Client({});
        try {
            const object = await client.send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
            if (Number(object.ContentLength) > 450000)
                throw fault(413, 'Photo exceeds the stored size limit.');
            const chunks = [];
            let size = 0;
            for await (const chunk of object.Body) {
                size += chunk.length;
                if (size > 450000) {
                    object.Body.destroy?.();
                    throw fault(413, 'Photo exceeds the stored size limit.');
                }
                chunks.push(Buffer.from(chunk));
            }
            return Buffer.concat(chunks);
        }
        catch (error) {
            // A missing historical object is a normal not-found response, not a service outage.
            if (error.name === "NoSuchKey" || error.code === "NoSuchKey")
                throw fault(404, "Photo unavailable in storage.");
            throw error;
        }
        finally {
            client.destroy();
        }
    }
    if (process.env.NODE_ENV === 'production')
        throw fault(503, 'Private photo storage is unavailable.');
    const filename = path.join(__dirname, 'private-media', key);
    try {
        if ((await fs.stat(filename)).size > 450000)
            throw fault(413, 'Photo exceeds the stored size limit.');
        return await fs.readFile(filename);
    } catch (error) {
        if (error.code === "ENOENT") throw fault(404, "Photo unavailable in storage.");
        throw error;
    }
}
// A sanitized version response contains consent metadata but no storage keys,
// raw image bytes, submission hashes or internal retry identifiers.
function visible(payload) {
    if (!payload)
        return null;
    const { submissionHash, editRequestId, editRequestHash, ...rest } = payload;
    return { ...rest, photos: (rest.photos || []).map(({ storageKey, sha256, data, ...photo }) => photo) };
}
// Build the report service around its database and photo adapters for production and isolated tests.
function createService(db, loadPhoto = readPhoto) {
    const selectEntry = `SELECT e.*, e.visit_date::text AS visit_day, w.name AS project,
        p.name AS pillar, b.work_ref IS NOT NULL AS business,
        pc.people_served, bm.reporting_month::text AS reporting_day, bm.employees,
        bm.hours_worked, bm.monthly_revenue, s.sync_status, r.review_no,
        r.review_status, v.version_payload
        FROM field_entries e JOIN work_items w USING(work_ref)
        JOIN pillars p USING(pillar_code) LEFT JOIN businesses b USING(work_ref)
        LEFT JOIN people_counts pc USING(entry_ref)
        LEFT JOIN business_measurements bm USING(entry_ref)
        JOIN field_sync_status s USING(entry_ref)
        LEFT JOIN entry_versions v ON v.entry_ref=e.entry_ref AND v.version_no=e.current_version_no
        LEFT JOIN LATERAL (SELECT review_no, review_status FROM entry_reviews
            WHERE entry_ref=e.entry_ref ORDER BY review_no DESC LIMIT 1) r ON true`;
    async function entry(tx, ref, actor, own) {
        const [row] = await tx.all(selectEntry + ' WHERE e.entry_ref=?' +
            (own ? ' AND e.recorded_by=?' : ''), own ? [ref, actor] : [ref]);
        if (!row)
            throw fault(404, 'Report unavailable.');
        return row;
    }
    // Retrieve the stored report version history for the requested entry.
    async function versions(tx, ref) {
        return tx.all(`SELECT version_no, base_version_no, author_ref, submitted_at, version_payload
            FROM entry_versions WHERE entry_ref=? ORDER BY version_no`, [ref]);
    }
    // Retrieve competing edits associated with the report.
    async function conflicts(tx, ref) {
        return tx.all(`SELECT conflict_no, left_version_no, right_version_no, resolved_version_no, resolved_at
            FROM sync_conflicts WHERE entry_ref=? ORDER BY conflict_no`, [ref]);
    }
    async function list(actor, own) {
        return db.all(`SELECT e.entry_ref, e.client_submission_uuid AS id, e.visit_date::text AS visit_date,
            e.recorded_by, e.current_version_no, w.name AS project, e.entry_type, e.note,
            p.people_served, r.review_no, r.review_status, s.sync_status,
            v.version_payload->>'category' AS category,
            CASE WHEN b.work_ref IS NULL THEN 'Project' ELSE 'Business' END AS work_type
            FROM field_entries e JOIN work_items w USING(work_ref)
            LEFT JOIN businesses b USING(work_ref)
            JOIN field_sync_status s USING(entry_ref) LEFT JOIN people_counts p USING(entry_ref)
            LEFT JOIN entry_versions v ON v.entry_ref=e.entry_ref AND v.version_no=e.current_version_no
            LEFT JOIN LATERAL (SELECT review_no, review_status FROM entry_reviews
              WHERE entry_ref=e.entry_ref ORDER BY review_no DESC LIMIT 1) r ON true
            ${own ? 'WHERE e.recorded_by=?' : ''}
            ORDER BY e.server_received_at DESC NULLS LAST, e.entry_ref`, own ? [actor] : []);
    }
    // Return the report, current version, historical versions and review information after access checks.
    async function detail(ref, actor, own) {
        const row = await entry(db, ref, actor, own);
        const history = await versions(db, ref);
        const reviewHistory = await db.all(`SELECT review_no, version_no, review_status, reviewer_ref,
            reviewed_at, review_note FROM entry_reviews WHERE entry_ref=? ORDER BY review_no`, [ref]);
        const unresolved = await conflicts(db, ref);
        const consents = await db.all(`SELECT a.storage_key,c.person_label,c.consent_giver,c.giver_role,
            c.consent_at,c.withdrawn_at FROM media_assets a JOIN asset_consents c USING(asset_ref)
            WHERE a.entry_ref=? ORDER BY a.asset_ref,c.consent_no`, [ref]);
        const stories = await db.all(`SELECT story_body,caption,publication_status FROM media_assets
            WHERE entry_ref=? AND asset_type='story'`, [ref]);
        const decorate = payload => {
            const p = visible(payload);
            if (p)
                p.photos = p.photos.map((photo, i) => ({
                    ...photo,
                    consentRecords: consents.filter(c => c.storage_key === payload.photos[i].storageKey)
                        .map(({ storage_key, ...c }) => c)
                }));
            return p;
        };
        const current = row.version_payload ? decorate(json(row.version_payload)) : null;
        // Very old records without version JSON still display their actual SQL data;
        // no invented missing category, consent or historical details.
        return {
            entryRef: ref, id: row.client_submission_uuid, project: row.project,
            recordedBy: row.recorded_by, currentVersion: row.current_version_no,
            reviewNo: row.review_no, status: row.review_status, syncStatus: row.sync_status,
            payload: current, legacy: current ? null : {
                date: row.visit_day, note: row.note,
                people: row.people_served, employees: row.employees, hours: row.hours_worked,
                revenue: row.monthly_revenue, month: row.reporting_day,
                gps: { latitude: row.latitude, longitude: row.longitude }, type: row.entry_type
            },
            stories, history: history.map(v => ({
                version: v.version_no, base: v.base_version_no,
                author: v.author_ref, submittedAt: v.submitted_at, payload: decorate(json(v.version_payload))
            })),
            reviews: reviewHistory, conflicts: unresolved
        };
    }
    async function photo(ref, actor, own, version, index) {
        const row = await entry(db, ref, actor, own);
        const [v] = await db.all('SELECT version_payload FROM entry_versions WHERE entry_ref=? AND version_no=?', [ref,
            version]);
        const p = json(v?.version_payload)?.photos?.[index];
        if (!p)
            throw fault(404, 'Photo unavailable.');
        return loadPhoto(p.storageKey, row.client_submission_uuid);
    }
    // Serialize operations on a report within the existing transaction.
    async function locked(tx, ref, actor, own) {
        const [id] = await tx.all('SELECT client_submission_uuid FROM field_entries WHERE entry_ref=?' +
            (own ? ' AND recorded_by=?' : ''), own ? [ref, actor] : [ref]);
        if (!id)
            throw fault(404, 'Report unavailable.');
        await tx.all('SELECT pg_advisory_xact_lock(hashtext(?))', [id.client_submission_uuid]);
        const [staff] = await tx.all(`SELECT staff_ref FROM staff_accounts WHERE staff_ref=?
            AND account_status='active' AND ${own ? 'field_app_access=true' : "role_code IN ('admin','editor')"}`, [actor]);
        if (!staff)
            throw fault(403, 'An authorized active staff account is required.');
        return entry(tx, ref, actor, own);
    }
    // Resolve the work item associated with the report payload.
    async function workFor(tx, payload) {
        const [work] = await tx.all(`SELECT w.work_ref,b.work_ref IS NOT NULL AS business FROM work_items w
            LEFT JOIN businesses b USING(work_ref) WHERE w.work_ref=?`, [payload.project]);
        if (!work)
            throw fault(400, 'Unknown work item.');
        return work;
    }
    // Store a new immutable version linked to its base version and author.
    async function insertVersion(tx, ref, version, base, actor, payload) {
        await tx.run(`INSERT INTO entry_versions(entry_ref,version_no,base_version_no,author_ref,submitted_at,version_payload)
            VALUES(?,?,?,?,now(),?)`, [ref, version, base, actor, JSON.stringify(payload)]);
    }
    // Write an audit record linking the staff action to its target report.
    async function audit(tx, ref, actor, action) {
        await tx.run(`INSERT INTO audit_events(event_ref,actor_ref,action,target_type,target_ref,occurred_at)
            VALUES(?,?,?,'field_entry',?,now())`, [crypto.randomUUID(), actor, action, ref]);
    }
    // An accepted edit updates the normalized metrics and current pointer in
    // the same transaction as a fresh pending review. Public queries already
    // exclude entries whose latest review is not approved.
    async function accept(tx, row, payload, version, actor, reason) {
        const metrics = validate(payload, await workFor(tx, payload));
        await tx.run(`UPDATE field_entries SET current_version_no=?,work_ref=?,entry_type=?,
            visit_date=?,latitude=?,longitude=?,note=? WHERE entry_ref=?`, [version,
            payload.project,
            metrics ? 'business_metrics' : 'people_served',
            payload.date,
            payload.gps.latitude, payload.gps.longitude, payload.note, row.entry_ref]);
        await tx.run(`INSERT INTO people_counts(entry_ref,people_served) VALUES(?,?)
            ON CONFLICT(entry_ref) DO UPDATE SET people_served=excluded.people_served`, [row.entry_ref,
        payload.people]);
        if (metrics) {
            await tx.run(`INSERT INTO business_measurements(entry_ref,reporting_month,employees,hours_worked,monthly_revenue,currency)
                VALUES(?,?,?,?,?,'SBD') ON CONFLICT(entry_ref) DO UPDATE SET
                reporting_month=excluded.reporting_month,employees=excluded.employees,
                hours_worked=excluded.hours_worked,monthly_revenue=excluded.monthly_revenue,currency=excluded.currency`, [row.entry_ref,
            payload.month + '-01',
            payload.employees,
            payload.hours,
            payload.revenue]);
        }
        else if (row.entry_type === 'business_metrics') {
            await tx.run('DELETE FROM business_measurements WHERE entry_ref=?', [row.entry_ref]);
        }
        await tx.run(`INSERT INTO entry_reviews(entry_ref,review_no,review_status,version_no,review_note)
            VALUES(?,?,'pending',?,?)`, [row.entry_ref, (row.review_no || 0) + 1, version, reason]);
        await audit(tx, row.entry_ref, actor, reason === 'Conflict resolution' ? 'resolve_conflict' : 'edit_report');
    }
    // Apply a proposed edit in a transaction, checking its ID and base version before changing the current
    // report.
    async function edit(ref, actor, own, input) {
        if (!uuid.test(input?.editId || '') || !Number.isInteger(input.baseVersion) || input.baseVersion < 1) {
            throw fault(400, 'Choose a valid report revision.');
        }
        const requestHash = digest({ baseVersion: input.baseVersion, changes: input.changes });
        return db.transaction(async (tx) => {
            const row = await locked(tx, ref, actor, own);
            const history = await versions(tx, ref);
            const prior = history.find(v => json(v.version_payload).editRequestId === input.editId);
            const open = (await conflicts(tx, ref)).filter(c => !c.resolved_at);
            if (prior) {
                if (json(prior.version_payload).editRequestHash !== requestHash || prior.author_ref !== actor) {
                    throw fault(409, 'This edit identifier has already been used.');
                }
                const isConflict = open.some(c => c.right_version_no === prior.version_no);
                return { conflict: isConflict, version: prior.version_no, currentVersion: row.current_version_no };
            }
            const base = history.find(v => v.version_no === input.baseVersion);
            if (!base)
                throw fault(409, 'This report version is unavailable. Refresh the report.');
            if (!['synced', 'conflict'].includes(row.sync_status))
                throw fault(409, 'The report is still syncing. Try again later.');
            const payload = corrected(json(base.version_payload), input.changes);
            validate(payload, await workFor(tx, payload));
            payload.editRequestId = input.editId;
            payload.editRequestHash = requestHash;
            const n = (history.at(-1)?.version_no || 0) + 1;
            await insertVersion(tx, ref, n, input.baseVersion, actor, payload);
            if (input.baseVersion !== row.current_version_no || open.length) {
                await tx.run(`INSERT INTO sync_conflicts(entry_ref,conflict_no,left_version_no,right_version_no)
                    VALUES(?,?,?,?)`, [ref, n, row.current_version_no, n]);
                await audit(tx, ref, actor, 'report_edit_conflict');
                return { conflict: true, version: n, currentVersion: row.current_version_no };
            }
            await accept(tx, row, payload, n, actor, 'Report correction');
            return { conflict: false, version: n, currentVersion: n };
        });
    }
    // Choosing a conflict branch is an explicit reviewer action. Preserve every
    // branch, copy the chosen content into a new version, and reopen approval.
    // If the original offline-upload conflict included new photos, register those
    // exact private objects and their original consent instead of uploading again.
    async function resolve(ref, actor, input) {
        if (!Number.isInteger(input?.version) || !Number.isInteger(input.currentVersion) ||
            !Number.isInteger(input.reviewNo))
            throw fault(400, 'Choose a valid version.');
        return db.transaction(async (tx) => {
            const row = await locked(tx, ref, actor, false);
            const open = (await conflicts(tx, ref)).filter(c => !c.resolved_at);
            const latestConflict = Math.max(0, ...open.map(c => c.conflict_no));
            if (!open.length || input.currentVersion !== row.current_version_no ||
                input.reviewNo !== row.review_no || input.conflictNo !== latestConflict) {
                throw fault(409, 'The report or conflict list changed. Reload before choosing.');
            }
            const history = await versions(tx, ref);
            const choices = new Set([row.current_version_no, ...open.map(c => c.right_version_no)]);
            const selected = history.find(v => v.version_no === input.version);
            if (!selected || !choices.has(input.version))
                throw fault(400, 'Choose the current or an unresolved version.');
            const payload = { ...json(selected.version_payload) };
            delete payload.editRequestId;
            delete payload.editRequestHash;
            delete payload.submissionHash;
            payload.resolution = { chosenVersion: input.version, previousVersion: row.current_version_no };
            validate(payload, await workFor(tx, payload));
            const n = (history.at(-1)?.version_no || 0) + 1;
            const currentPhotos = json(row.version_payload)?.photos || [];
            const keys = payload.photos.map(p => p.storageKey);
            if (JSON.stringify(keys) !== JSON.stringify(currentPhotos.map(p => p.storageKey))) {
                // Removed or replaced assets stay in history but cannot reappear publicly.
                await tx.run("UPDATE media_assets SET publication_status='draft' WHERE entry_ref=? AND asset_type='photo' AND publication_status='published'", [ref]);
                for (const [i, p] of payload.photos.entries()) {
                    if (!photoKey(p.storageKey, row.client_submission_uuid))
                        throw fault(400, 'Stored photo reference is invalid.');
                    const [existing] = await tx.all('SELECT asset_ref FROM media_assets WHERE entry_ref=? AND storage_key=?', [ref,
                        p.storageKey]);
                    if (existing)
                        continue; // retain original consent, including withdrawals
                    const bytes = await loadPhoto(p.storageKey, row.client_submission_uuid);
                    const complete = { ...p, data: 'data:image/jpeg;base64,' + bytes.toString('base64') };
                    const consent = PhotoConsent.consentRows(complete, payload.reportVersion);
                    const asset = ref + '-V' + n + '-P' + (i + 1);
                    await tx.run(`INSERT INTO media_assets(asset_ref,entry_ref,asset_type,storage_key,publication_status)
                        VALUES(?,?,'photo',?,'draft')`, [asset, ref, p.storageKey]);
                    for (const [j, c] of consent.entries()) {
                        await tx.run(`INSERT INTO asset_consents(asset_ref,consent_no,person_label,consent_giver,giver_role,consent_at)
                            VALUES(?,?,?,?,?,?)`, [asset, j + 1, c.person, c.giver, c.role, p.consentAt]);
                    }
                    await tx.run(`INSERT INTO media_uploads(asset_ref,upload_state,bytes_uploaded,bytes_total,last_attempt_at)
                        VALUES(?,'complete',?,?,now())`, [asset, bytes.length, bytes.length]);
                }
            }
            await insertVersion(tx, ref, n, input.version, actor, payload);
            await tx.run(`UPDATE sync_conflicts SET resolved_version_no=?,resolved_at=now()
                WHERE entry_ref=? AND resolved_at IS NULL`, [n, ref]);
            await accept(tx, row, payload, n, actor, 'Conflict resolution');
            return { version: n, status: 'pending' };
        });
    }
    return { list, detail, photo, edit, resolve };
}
// The field server already owns a pg pool. Adapt it without creating another
// connection pool or modifying the deployed TLS/secrets configuration.
function pgAdapter(pool) {
    function adapter(client) {
        const query = (sql, args) => {
            let i = 0;
            return client.query(sql.replace(/\?/g, () => '$' + (++i)), args);
        };
        return { all: async (sql, args = []) => (await query(sql, args)).rows, run: query };
    }
    return {
        ...adapter(pool), transaction: async (task) => {
            const client = await pool.connect();
            try {
                await client.query('BEGIN');
                const result = await task(adapter(client));
                await client.query('COMMIT');
                return result;
            }
            catch (error) {
                await client.query('ROLLBACK');
                throw error;
            }
            finally {
                client.release();
            }
        }
    };
}
module.exports = { createService, pgAdapter, corrected, validate, photoKey, readPhoto, visible, uuid };
