// Regression coverage for the associated application behavior using local fixtures or simulated
// services; no live AWS writes.
// Exercise the service worker's cache logic without touching the real PWA's storage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const scope = 'https://example.org/field/';
const events = new Map();
const cached = [];
const deleted = [];
const cache = {
    async addAll(requests) { cached.push(...requests.map(r => r.url)); },
    async match(req) { return cached.includes(req.url) ? 'cached shell asset' : undefined; }
};
let claimed = false;
const context = {
    self: {
        registration: { scope },
        addEventListener(type, fn) { events.set(type, fn); },
        async skipWaiting() { },
        clients: { async claim() { claimed = true; } }
    },
    caches: {
        async open() { return cache; },
        async keys() { return ['src-field-v16:' + scope, 'src-field-v17:' + scope, 'other-app']; },
        async delete(key) { deleted.push(key); }
    },
    URL, Request, location: { origin: 'https://example.org' },
    async fetch() { return 'network'; }
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8'), context);
async function lifecycle(type) {
    let pending;
    events.get(type)({ waitUntil(promise) { pending = promise; } });
    await pending;
}
(async () => {
    await lifecycle('install');
    assert(cached.includes(scope + 'index.html'));
    assert(cached.includes(scope + 'photo-consent.js'));
    assert(cached.includes(scope + 'report-fields.js'));
    assert(cached.includes(scope + 'report-editor.js'));
    assert(fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8').includes('id="privacy-policy"'));
    await lifecycle('activate');
    assert.deepEqual(deleted, ['src-field-v16:' + scope, 'src-field-v17:' + scope]);
    assert(claimed);
    for (const [url, method] of [[scope + 'api/projects',
        'GET'],
    [scope + 'api/records',
        'POST'],
    [scope + 'api/report-photo',
        'GET'],
    [scope + 'api/report-edit',
        'POST'],
    ['https://elsewhere.org/',
        'GET']]) {
        let handled = false;
        events.get('fetch')({ request: { url, method }, respondWith() { handled = true; } });
        assert.equal(handled, false);
    }
    let result;
    events.get('fetch')({
        request: {
            url: scope + 'index.html',
            method: 'GET'
        },
        respondWith(promise) { result = promise; }
    });
    assert.equal(await result, 'cached shell asset');
    console.log('Service-worker cache: v18 assets, offline policy, old cache cleanup, network-only APIs: PASS');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
