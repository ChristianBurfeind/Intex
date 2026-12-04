// Regression coverage for the associated application behavior using local fixtures or simulated
// services; no live AWS writes.
/* Exercise the real record route with simulated database and private S3 clients.
 * This is not a PostgreSQL integration test; it checks SQL arguments, access,
 * pending approval, retry hashes, and the v3/v4 payload paths without credentials.
 */
const assert = require('node:assert/strict');
const Module = require('node:module');
const crypto = require('node:crypto');
const C = require('../public/photo-consent');
const F = require('../public/report-fields');
const routes = new Map();
const calls = [];
const uploads = [];
const entries = new Map();
const versions = new Map();
let staff = { staff_ref: 'STAFF-1', field_app_access: true, role_code: 'field_worker' };
let authenticated = true;
const fakeApp = {
    use() { },
    get(path, ...handlers) { routes.set(`GET ${path}`, handlers); },
    post(path, ...handlers) { routes.set(`POST ${path}`, handlers); }
};
const express = Object.assign(() => fakeApp, { json: () => () => { }, static: () => () => { } });
function rows(value = []) { return { rows: value }; }
class Pool {
    async query(sql) {
        if (sql.includes('field_app_sessions'))
            return rows(authenticated ? [{ ref: staff.staff_ref }] : []);
        if (sql.includes('staff_accounts'))
            return rows([staff]);
        throw Error('Unexpected pool query: ' + sql);
    }
    async connect() {
        return {
            async query(sql, args = []) {
                calls.push({ sql, args: structuredClone(args) });
                if (sql.includes('SELECT * FROM field_entries'))
                    return rows(entries.has(args[0]) ? [entries.get(args[0])] : []);
                if (sql.includes('SELECT * FROM entry_versions'))
                    return rows(versions.get(args[0]) || []);
                if (sql.includes('SELECT w.*,b.work_ref'))
                    return rows([{ work_ref: 'P1', business: false }]);
                if (sql.includes('INSERT INTO field_entries')) {
                    entries.set(args[1], { entry_ref: args[0], recorded_by: args[3] });
                }
                if (sql.includes('INSERT INTO entry_versions')) {
                    const baseline = sql.includes('1,NULL');
                    const version = { version_no: baseline ? 1 : args[1], version_payload: args.at(-1) };
                    versions.set(args[0], [...(versions.get(args[0]) || []), version]);
                }
                return rows();
            },
            release() { }
        };
    }
    async end() { }
}
const originalLoad = Module._load;
const priorEnv = { ...process.env };
process.env.DATABASE_URL = 'postgresql://unused';
process.env.S3_BUCKET = 'test-private-bucket';
process.env.NODE_ENV = 'test';
delete process.env.DB_CA_FILE;
Module._load = function(id, ...args) {
    if (id === 'dotenv')
        return { config() { } };
    if (id === 'express')
        return express;
    if (id === 'pg')
        return { Pool };
    if (id === '@aws-sdk/client-s3')
        return {
            S3Client: class {
                async send(command) { uploads.push(command.input); }
            },
            PutObjectCommand: class {
                constructor(input) { this.input = input; }
            }
        };
    return originalLoad.call(this, id, ...args);
};
try {
    require('../server');
}
finally {
    Module._load = originalLoad;
}
async function submit(body, token = 'a'.repeat(64)) {
    const handlers = routes.get('POST /api/records');
    const req = { body, get(name) { return name === 'Authorization' && token ? `Bearer ${token}` : ''; } };
    const res = {
        code: 200, data: null,
        status(code) {
            this.code = code;
            return this;
        },
        sendStatus(code) {
            this.code = code;
            return this;
        },
        json(data) {
            this.data = data;
            return this;
        }
    };
    let routePromise;
    await handlers[0](req, res, error => {
        if (error)
            throw error;
        routePromise = handlers[1](req, res, error => { throw error; });
    });
    if (routePromise)
        await routePromise;
    return res;
}
const jpeg = 'data:image/jpeg;base64,AA==';
const now = '2026-12-03T20:00:00.000Z';
const noPeople = C.forSubmission({ ...C.newPhoto(jpeg), consentMode: 'no-people', confirmed: true, consentAt: now });
const mixed = {
    ...C.newPhoto(jpeg), confirmed: true, consentAt: now, consentEntries: [
        { person: 'Adult Example', role: 'self', guardian: '' },
        { person: 'Minor Example', role: 'guardian', guardian: 'Guardian Example' }
    ]
};
const record = {
    id: crypto.randomUUID(), reportVersion: 4, project: 'P1', projectName: 'Test project',
    date: '2026-12-03', savedAt: now, type: 'Project visit', gps: { latitude: -9, longitude: 160 },
    fieldWorkers: 1, people: 0, employees: 0, hours: 0, revenue: 0, note: 'test',
    category: F.categories[0], details: {
        support: ['Books or supplies'], school: 'School',
        term: '2026', students: 7, items: [{ item: 'Books', quantity: 7, unit: '' }]
    },
    photos: [noPeople, mixed]
};
(async () => {
    assert.equal((await submit(record, '')).code, 401);
    staff.field_app_access = false;
    assert.equal((await submit(record)).code, 403);
    staff.field_app_access = true;
    assert.equal((await submit({
        ...record,
        photos: [...record.photos,
        ...record.photos,
        ...record.photos]
    })).code, 400);
    assert.equal((await submit({ ...record, photos: [{ ...mixed, confirmed: false }] })).code, 400);
    assert.equal((await submit({ ...record, details: { ...record.details, items: [] } })).code, 400);
    assert.equal(calls.length, 0);
    assert.equal((await submit(record)).code, 200);
    assert.equal(uploads.length, 2);
    assert(uploads.every(u => u.Bucket === 'test-private-bucket' && u.ContentType === 'image/jpeg' && !u.ACL));
    const consentCalls = calls.filter(c => c.sql.includes('INSERT INTO asset_consents'));
    assert.equal(consentCalls.length, 2);
    assert.deepEqual(consentCalls.map(c => c.args.slice(2, 5)), [
        ['Adult Example', 'Adult Example', 'self'], ['Minor Example', 'Guardian Example', 'guardian']
    ]);
    assert(consentCalls.every(c => c.args[0].endsWith('-P2')));
    const ref = 'FR-' + record.id;
    const stored = versions.get(ref)[0].version_payload;
    assert.deepEqual(stored.details.items, record.details.items);
    assert.equal(stored.photos[0].consentMode, 'no-people');
    assert.deepEqual(stored.photos[1].consentEntries, mixed.consentEntries);
    assert(stored.photos.every(photo => photo.storageKey && photo.sha256 && !photo.data));
    assert(calls.some(c => c.sql.includes("'pending'")));
    assert.equal((await submit(record)).code, 200);
    assert.equal(uploads.length, 2); // retry must not duplicate photos or entries
    assert.equal(versions.get(ref).length, 1);
    staff.staff_ref = 'STAFF-2';
    assert.equal((await submit(record)).code, 403);
    staff.staff_ref = 'STAFF-1';
    const conflict = { ...record, note: 'changed' };
    assert.equal((await submit(conflict)).code, 409);
    assert.equal(versions.get(ref).length, 2);
    assert.equal(uploads.length, 4);
    // A v3 payload already on a device still submits without conversion.
    const { items, ...details } = record.details;
    const legacy = {
        ...record, id: crypto.randomUUID(), reportVersion: 3,
        details: { ...details, item: 'Books', quantity: 7 },
        photos: [{ data: jpeg, consent: 'Old Adult', confirmed: true, consentAt: now }]
    };
    assert.equal((await submit(legacy)).code, 200);
    assert.equal((await submit(legacy)).code, 200);
    assert.equal(versions.get('FR-' + legacy.id).length, 1);
    assert.equal(uploads.length, 5);
    console.log('Real submission route with mock DB/S3: authorization, validation, consent rows, private media, pending review, duplicate retry, conflict, legacy v3: PASS');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
}).finally(() => {
    for (const key of Object.keys(process.env))
        if (!(key in priorEnv))
            delete process.env[key];
    Object.assign(process.env, priorEnv);
});
