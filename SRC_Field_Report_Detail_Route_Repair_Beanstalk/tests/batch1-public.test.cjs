const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const root = require('node:path').join(__dirname, '../SRCA-public site/');
const read = p => fs.readFileSync(root + p, 'utf8');
// Simulate browser controls and Leaflet marker layer, without network access.
function runMap(locations, leaflet = true) {
    const control = () => ({ value: 'all', disabled: true, addEventListener(_, fn) { this.change = fn; } });
    const type = control(), category = control(), status = {}, background = { hidden: true };
    const layer = { points: [], addTo() { return this; }, clearLayers() { this.points = []; } };
    const map = { createPane() { return {}; }, getPane() { return { style: {} }; }, setView() { return this; }, fitBounds() { }, invalidateSize() { } };
    const element = { parentElement: { querySelector(s) { return ({ '.map-status': status, '.map-background-status': background, '.map-project-data': { textContent: JSON.stringify(locations) }, '[data-map-type]': type, '[data-map-category]': category })[s]; } } };
    const L = { map: () => map, divIcon: () => ({}), layerGroup: () => layer, marker: (point, opts) => ({ addTo(l) { l.points.push(opts.title); return this; }, bindPopup() { return this; }, bindTooltip() { return this; } }), geoJSON: () => ({ addTo() { } }) };
    vm.runInNewContext(read('public/site.js'), { document: { querySelector: () => null, querySelectorAll: s => s === '[data-project-map]' ? [element] : [], addEventListener() { }, createElement: () => ({ append() { } }) }, navigator: {}, window: { L: leaflet ? L : null, addEventListener() { } }, L, fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }), requestAnimationFrame() { } });
    return { type, category, status, layer };
}
const make = (name, type, categories, lat = -9) => ({ name, type, categories, lat, lon: 160, url: '/projects/x' });
const fixtures = [make('School', 'project', ['Education Support']), make('Water', 'project', ['Clean Water and Sanitation (WASH)']), make('Shop', 'business', []), make('Mixed', 'business', ['Education Support', 'Humanitarian Assistance']), make('Outside', 'project', [], 0)];
const m = runMap(fixtures);
assert.equal(m.layer.points.length, 4);
m.type.value = 'business';
m.type.change();
assert.deepEqual(m.layer.points, ['Shop', 'Mixed']);
m.category.value = 'Education Support';
m.category.change();
assert.deepEqual(m.layer.points, ['Mixed']);
m.category.value = 'Housing Repair/Improvement';
m.category.change();
assert.equal(m.layer.points.length, 0);
assert.match(m.status.textContent, /No published/);
m.category.value = 'uncategorized';
m.category.change();
assert.deepEqual(m.layer.points, ['Shop']);
m.type.value = 'all';
m.category.value = 'all';
m.category.change();
assert.equal(m.layer.points.length, 4);
assert.match(runMap([], false).status.textContent, /could not load/);
console.log('PASS: default, type, combined category, empty, uncategorized, reset, geographic bounds, missing Leaflet');
// Compile EJS code blocks with a minimal test renderer (not the actual EJS library).
function render(src, locals) {
    let code = 'let out="";\n'; let last = 0; for (const match of src.matchAll(/<%([#=-]?)([\s\S]*?)%>/g)) {
        code += 'out+=' + JSON.stringify(src.slice(last, match.index)) + ';\n';
        if (match[1] === '=' || match[1] === '-')
            code += 'out+=String(' + match[2] + ');\n';
        else if (match[1] !== '#')
            code += match[2] + '\n';
        last = match.index + match[0].length;
    } code += 'out+=' + JSON.stringify(src.slice(last)) + ';return out;'; return Function(...Object.keys(locals), code)(...Object.values(locals));
}
const html = render(read('views/partials/map.ejs'), { items: [{ name: '</script><script>bad</script>', work_ref: 'x/y', lat: -9, lon: 160, business_ref: 'x', report_categories: ['Education Support', 'unknown'] }, { lat: null, lon: 160 }] });
const payload = html.match(/class="map-project-data">([\s\S]*?)<\/script>/)[1];
assert(!payload.includes('<'));
const data = JSON.parse(payload);
assert.equal(data.length, 1);
assert.equal(data[0].url, '/businesses/x%2Fy');
assert.deepEqual(data[0].categories, ['Education Support']);
assert.equal(data[0].name, '</script><script>bad</script>');
const nav = render(read('views/partials/header.ejs'), { title: 'Test', cms: {}, pathName: '/contact', demo: false });
const primary = nav.split('<nav class="nav"')[1].split('<details')[0];
assert.match(primary, /href="\/contact" aria-current="page"/);
assert(!primary.includes('/impact-map'));
assert.match(nav.split('<details class="more"')[1].split('</details>')[0], /\/impact-map/);
for (const file of ['views/contact.ejs', 'views/partials/footer.ejs', 'views/map.ejs'])
    render(read(file), { include: () => '', contacts: [], office: require('../SRCA-public site/lib/office-contact').defaults, cms: { sections: [] }, pathName: '/contact', portal: false, fieldApp: false, lastYear: 2025, year: 2025, snapshot: 'now', number: String, date: String, then: { locations: 0 }, now: { locations: 0 }, items: [] });
console.log('PASS: template code blocks, safe JSON serialization, navigation destinations');
(async () => { const calls = []; const db = { postgres: true, all: async (sql, params) => { calls.push({ sql, params }); return sql.includes('SELECT DISTINCT a.work_ref') ? [{ work_ref: 'a', category: 'Education Support' }] : [{ work_ref: 'a' }, { work_ref: 'b' }]; } }; const mod = { exports: {} }; vm.runInNewContext(read('lib/public-data.js'), { require: name => name === './db' ? db : require('../SRCA-public site/lib/photo-publication-policy'), module: mod }); const result = await mod.exports.mapWorkList('2025-01-01'); assert.equal(result[0].report_categories[0], 'Education Support'); assert.equal(result[1].report_categories.length, 0); assert.equal(calls[1].params[0], '2025-01-01'); assert.match(calls[1].sql, /a.visit_date < \?/); assert.match(calls[1].sql, /v.version_no = e.current_version_no/); assert.match(calls[1].sql, /r.position=1/); db.postgres = false; calls.length = 0; await mod.exports.mapWorkList(); assert.equal(calls.length, 1); console.log('PASS: category query parameters, approval and baseline-version predicates, historical cutoff, SQLite fallback (mock database)'); })().catch(e => { console.error(e); process.exitCode = 1; });
