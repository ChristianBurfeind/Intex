// Regression coverage for the associated application behavior using local fixtures or simulated
// services; no live AWS writes.
/* Transaction and authorization regression tests with a deterministic SQL adapter.
 * No PostgreSQL/AWS credentials required. SQL syntax and grants still need Aurora testing.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createService, corrected, validate, visible, photoKey } = require('../SRCA_Field_App/report-revisions');
const F = require('../SRCA_Field_App/public/report-fields');
const id = '12345678-1234-4123-8123-123456789abc', ref = 'FR-' + id;
const baseline = {
    id,
    reportVersion: 4,
    project: 'P1',
    projectName: 'Example project',
    type: 'Project visit',
    date: '2026-12-03',
    savedAt: '2026-12-03T12:00:00Z',
    gps: {
        latitude: -9,
        longitude: 160,
        accuracy: 5
    },
    note: 'Original',
    people: 0,
    employees: 0,
    hours: 0,
    revenue: 0,
    fieldWorkers: 2,
    category: F.categories[0],
    details: {
        support: ['Books or supplies'],
        school: 'School',
        term: '2026',
        students: 5,
        items: [{
            item: 'Books',
            quantity: 5,
            unit: ''
        }]
    },
    photos: [{
        storageKey: id + '/0.jpg',
        sha256: 'private',
        consentMode: 'no-people',
        consentEntries: [],
        confirmed: true,
        consentAt: '2026-12-03T12:00:00Z',
        policyVersion: 'draft-2026-12-03'
    }],
    submissionHash: 'original'
};
function fixture() {
    let state = {
        entry: {
            entry_ref: ref,
            client_submission_uuid: id,
            recorded_by: 'worker',
            current_version_no: 1,
            entry_type: 'people_served',
            project: 'Example project',
            review_no: 2,
            review_status: 'approved',
            sync_status: 'synced'
        },
        versions: [{
            version_no: 1,
            base_version_no: null,
            author_ref: 'worker',
            version_payload: structuredClone(baseline)
        }],
        reviews: [{
            review_no: 2,
            version_no: 1,
            review_status: 'approved'
        }],
        conflicts: [],
        audit: [],
        people: 0
    };
    function copy(x) { return structuredClone(x); }
    const db = {
        async all(sql, args = []) {
            const e = state.entry;
            if (sql.includes('pg_advisory_xact_lock'))
                return [];
            if (sql.includes('FROM staff_accounts'))
                return (args[0] === (sql.includes('field_app_access') ? 'worker' : 'admin')) ? [{ staff_ref: args[0] }] : [];
            if (sql.includes('SELECT client_submission_uuid FROM field_entries'))
                return args[0] === ref &&
                    (args.length === 1 ||
                        args[1] === e.recorded_by) ? [{ client_submission_uuid: id }] : [];
            if (sql.includes('SELECT e.*'))
                return args[0] === ref && (args.length === 1 || args[1] === e.recorded_by) ? [copy({
                    ...e,
                    version_payload: state.versions.find(v => v.version_no === e.current_version_no)?.version_payload
                })] : [];
            if (sql.includes('SELECT version_payload FROM entry_versions'))
                return copy(state.versions.filter(v => v.version_no === args[1]));
            if (sql.includes('FROM entry_versions WHERE entry_ref='))
                return copy(state.versions);
            if (sql.includes('FROM entry_reviews WHERE entry_ref='))
                return copy(state.reviews);
            if (sql.includes('FROM sync_conflicts WHERE entry_ref='))
                return copy(state.conflicts);
            if (sql.includes('FROM work_items w'))
                return args[0] === 'P1' ? [{ work_ref: 'P1', business: false }] : [];
            if (sql.includes('FROM media_assets'))
                return [];
            throw Error('Unexpected SELECT ' + sql);
        },
        async run(sql, args = []) {
            if (sql.includes('INSERT INTO entry_versions'))
                state.versions.push({
                    version_no: args[1],
                    base_version_no: args[2],
                    author_ref: args[3],
                    version_payload: JSON.parse(args[4])
                });
            else if (sql.includes('UPDATE field_entries'))
                Object.assign(state.entry, { current_version_no: args[0], entry_type: args[2] });
            else if (sql.includes('INSERT INTO people_counts'))
                state.people = args[1];
            else if (sql.includes('INSERT INTO entry_reviews')) {
                state.reviews.push({ review_no: args[1], version_no: args[2], review_status: 'pending' });
                Object.assign(state.entry, { review_no: args[1], review_status: 'pending' });
            }
            else if (sql.includes('INSERT INTO sync_conflicts')) {
                state.conflicts.push({
                    conflict_no: args[1],
                    left_version_no: args[2],
                    right_version_no: args[3],
                    resolved_at: null
                });
                state.entry.sync_status = 'conflict';
            }
            else if (sql.includes('UPDATE sync_conflicts')) {
                state.conflicts.forEach(c => {
                    if (!c.resolved_at) {
                        c.resolved_at = 'now';
                        c.resolved_version_no = args[0];
                    }
                });
                state.entry.sync_status = 'synced';
            }
            else if (sql.includes('INSERT INTO audit_events'))
                state.audit.push(args[2]);
            else
                throw Error('Unexpected write ' + sql);
        },
        async transaction(fn) {
            const before = copy(state);
            try {
                return await fn(db);
            }
            catch (error) {
                state = before;
                throw error;
            }
        }
    };
    return {
        service: createService(db, async (key, owner) => {
            assert(photoKey(key, owner));
            return Buffer.from('fictional');
        }),
        state: () => state
    };
}
const editInput = (baseVersion, changes) => ({ baseVersion, changes, editId: randomUUID() });
test('approved correction creates immutable version and pending review; retry is idempotent', async () => {
    const f = fixture(), input = editInput(1, { note: 'Corrected', fieldWorkers: 3 });
    const result = await f.service.edit(ref, 'worker', true, input);
    assert.equal(result.version, 2);
    assert.equal(f.state().entry.review_status, 'pending');
    assert.equal(f.state().reviews.at(-1).version_no, 2);
    assert.equal(f.state().versions[0].version_payload.note, 'Original');
    assert.equal(f.state().versions[1].version_payload.note, 'Corrected');
    assert.deepEqual(f.state().versions[1].version_payload.photos, baseline.photos);
    assert.equal((await f.service.edit(ref, 'worker', true, input)).version, 2);
    assert.equal(f.state().versions.length, 2);
    await assert.rejects(f.service.edit(ref, 'worker', true, {
        ...input,
        changes: { note: 'Different' }
    }), { status: 409 });
});
test('stale edit preserved; explicit administrator resolution creates new pending version', async () => {
    const f = fixture();
    await f.service.edit(ref, 'worker', true, editInput(1, { note: 'First' }));
    const stale = editInput(1, { note: 'Second' });
    const result = await f.service.edit(ref, 'worker', true, stale);
    assert.equal(result.conflict, true);
    assert.equal(f.state().entry.current_version_no, 2);
    assert.equal(f.state().versions[2].version_payload.note, 'Second');
    await assert.rejects(f.service.resolve(ref, 'worker', {
        version: 3,
        currentVersion: 2,
        reviewNo: 3,
        conflictNo: 3
    }), { status: 403 });
    await assert.rejects(f.service.resolve(ref, 'admin', {
        version: 3,
        currentVersion: 2,
        reviewNo: 2,
        conflictNo: 3
    }), { status: 409 });
    const resolution = await f.service.resolve(ref, 'admin', {
        version: 3,
        currentVersion: 2,
        reviewNo: 3,
        conflictNo: 3
    });
    assert.equal(resolution.version, 4);
    assert.equal(f.state().versions.length, 4);
    assert.equal(f.state().versions[3].version_payload.note, 'Second');
    assert.equal(f.state().entry.review_status, 'pending');
    assert.equal(f.state().conflicts[0].resolved_version_no, 4);
    assert.equal((await f.service.edit(ref, 'worker', true, stale)).conflict, false);
});
test('access, validation, private photos and original evidence', async () => {
    const f = fixture();
    await assert.rejects(f.service.detail(ref, 'other', true), { status: 404 });
    await assert.rejects(f.service.photo(ref, 'other', true, 1, 0), { status: 404 });
    assert.equal((await f.service.photo(ref, 'worker', true, 1, 0)).toString(), 'fictional');
    const d = await f.service.detail(ref, 'worker', true);
    assert(!('storageKey' in d.payload.photos[0]));
    assert(!('submissionHash' in d.payload));
    await assert.rejects(f.service.edit(ref, 'worker', true, editInput(1, { photos: [] })), { status: 400 });
    await assert.rejects(f.service.edit(ref, 'worker', true, editInput(1, {
        gps: {
            latitude: 99,
            longitude: 0
        }
    })), { status: 400 });
    await assert.rejects(f.service.edit(ref, 'worker', true, editInput(1, {
        details: {
            ...baseline.details,
            items: []
        }
    })), { status: 400 });
    assert.equal(f.state().versions.length, 1);
    assert.equal(corrected(baseline, { gps: { latitude: -9, longitude: 160 } }).gps.accuracy, 5);
    assert.equal(corrected(baseline, { gps: { latitude: -8, longitude: 160 } }).gps.corrected, true);
    assert.equal(validate(baseline, { business: false }), false);
    assert.equal(photoKey(id + '/../other.jpg', id), false);
    assert.equal(photoKey('other/0.jpg', id), false);
    assert.equal(visible(baseline).photos[0].sha256, undefined);
});
test('admin approval checks the exact current version, review number and reviewer', async () => {
    const Module = require('node:module');
    const calls = [];
    let report = {
        review_no: 5,
        review_status: 'pending',
        sync_status: 'synced',
        current_version_no: 3,
        version_no: 3
    };
    const tx = {
        async all(sql, args) {
            if (sql.includes('SELECT client_submission_uuid'))
                return [{ client_submission_uuid: id }];
            if (sql.includes('pg_advisory_xact_lock'))
                return [];
            if (sql.includes('FROM entry_reviews'))
                return [report];
            if (sql.includes('FROM staff_accounts'))
                return args[0] === 'admin' ? [{ staff_ref: 'admin' }] : [];
            throw Error(sql);
        }, async run(sql, args) { calls.push({ sql, args }); }
    };
    const adapter = { transaction: fn => fn(tx) };
    const original = Module._load;
    Module._load = function(name, ...args) {
        if (name === '../SRCA-public site/lib/db')
            return adapter;
        return original.call(this, name, ...args);
    };
    let decide;
    try {
        ({ decide } = require('../srca-admin 7/field-review'));
    }
    finally {
        Module._load = original;
    }
    const data = { entryRef: ref, reviewNo: 5, currentVersion: 3, decision: 'approved' };
    assert.equal((await decide({ ...data, currentVersion: 2 }, 'admin'))[0], 409);
    assert.equal((await decide({ ...data, reviewNo: 4 }, 'admin'))[0], 409);
    assert.equal((await decide(data, 'worker'))[0], 403);
    report = { ...report, sync_status: 'conflict' };
    assert.equal((await decide(data, 'admin'))[0], 409);
    assert.equal(calls.length, 0);
    report = { ...report, sync_status: 'synced' };
    assert.equal((await decide(data, 'admin'))[0], 200);
    assert.deepEqual(calls[0].args, [ref, 6, 'approved', 'admin', 3]);
    assert(calls[1].sql.includes('audit_events'));
});
