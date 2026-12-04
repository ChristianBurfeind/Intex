const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const policy = require('../SRCA-public site/lib/photo-publication-policy');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
function setup() {
    const calls = [];
    const state = { eligible: true, withdrawn: false, publication_status: 'draft', staff: true, missing: false };
    const db = { postgres: true, async all(sql, params = []) {
        calls.push({ sql, params });
        if (sql.includes('FROM staff_accounts')) return state.staff ? [{ staff_ref: 'editor' }] : [];
        if (sql.includes('pg_advisory_xact_lock')) return [{}];
        if (sql.startsWith('SELECT e.client_submission_uuid')) return [{ client_submission_uuid: 'id' }];
        if (sql.includes('AS eligible')) return [{ ...state, asset_ref: 'photo-1' }];
        return [];
    }, async run(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('UPDATE media_assets')) {
            state.publication_status = params[0];
            if (params[0] === 'withdrawn') { state.withdrawn = true; state.eligible = false; }
        }
    }, async transaction(fn) { return fn(this); } };
    const pub = { exports: {} };
    vm.runInNewContext(read('SRCA-public site/lib/public-data.js'), {
        require: name => name === './db' ? db : policy, module: pub
    });
    const mod = { exports: {} };
    vm.runInNewContext(read('srca-admin 7/photo-publication.js'), { module: mod, require: name => {
        if (name.endsWith('/lib/db')) return db;
        if (name.endsWith('/public-data')) return pub.exports;
        if (name.endsWith('/photo-publication-policy')) return policy;
        if (name === 'node:crypto') return require(name);
        return { photoKey: () => true, readPhoto: async () => { if (state.missing) throw Object.assign(new Error('missing'), {status:404}); return Buffer.from('test'); } };
    } });
    return { svc: mod.exports, pub: pub.exports, calls, state };
}
test('private inventory includes all stored photos; public galleries and media share eligibility', async () => {
    const { svc, pub, calls } = setup();
    await svc.list();
    await pub.assets('project-A');
    await pub.photo('photo-1');
    assert.match(calls[0].sql, /LEFT JOIN businesses/);
    assert.match(calls[0].sql, /WHERE m.asset_type='photo' ORDER BY/);
    for (const query of calls) {
        assert(query.sql.includes(policy.photoEligibility));
        assert.match(query.sql, /withdrawn_at IS NOT NULL/);
        assert.match(query.sql, /consentMode'='no-people'/);
    }
    assert.equal(calls[1].params[0], 'project-A');
    assert.equal(calls[2].params[0], 'photo-1');
    assert.match(calls[1].sql, /publication_status\)='published'/);
});
test('publish, remove, republish and durable withdrawal; authorization and audit', async () => {
    const { svc, state, calls } = setup();
    assert.equal((await svc.setStatus('photo-1', 'publish', 'editor'))[0], 200);
    assert.equal(state.publication_status, 'published');
    state.eligible = false;
    assert.equal((await svc.setStatus('photo-1', 'unpublish', 'editor'))[0], 200);
    assert.equal(state.publication_status, 'draft');
    assert.equal((await svc.setStatus('photo-1', 'publish', 'editor'))[0], 409);
    state.eligible = true;
    assert.equal((await svc.setStatus('photo-1', 'publish', 'editor'))[0], 200);
    assert.equal((await svc.setStatus('photo-1', 'withdraw', 'editor'))[0], 200);
    assert.equal(state.publication_status, 'withdrawn');
    assert.equal((await svc.setStatus('photo-1', 'publish', 'editor'))[0], 409);
    await svc.setStatus('photo-1', 'unpublish', 'editor');
    assert.equal(state.publication_status, 'withdrawn');
    state.staff = false;
    assert.equal((await svc.setStatus('photo-1', 'withdraw', 'viewer'))[0], 403);
    assert(calls.some(c => c.params.includes('withdraw_photo_consent')));
    assert.match(read('SRCA_Field_App/report-revisions.js'), /asset_type='photo' AND publication_status='published'/);
});
test('admin script URL is within Cognito protected path and public media is not cached by app', () => {
    assert.match(read('srca-admin 7/public/public-photos.html'), /src="\/admin\/public-photos\.js"/);
    assert.match(read('srca-admin 7/server.js'), /route === '\/admin\/public-photos\.js'/);
    assert.match(read('SRCA-public site/routes/public.js'), /router.get\("\/media\/:ref", async \(req, res\) => \{\s*res.set\("Cache-Control", "private, no-store"\)/);
});

test('missing storage blocks publication without altering the private record', async () => {
    const { svc, state } = setup();
    state.missing = true;
    assert.equal((await svc.setStatus('photo-1', 'publish', 'editor'))[0], 409);
    assert.equal(state.publication_status, 'draft');
    assert.equal((await svc.setStatus('photo-1', 'withdraw', 'editor'))[0], 200);
});
