// Exercise real SQLite published-revision selection, editor save mapping, and preview rendering.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srca-office-'));
delete process.env.DATABASE_URL;
delete process.env.DB_HOST;
process.env.NODE_ENV = 'test';
process.env.LOCAL_DB = path.join(tmp, 'test.sqlite');
const db = require('../SRCA-public site/lib/db');
const office = require('../SRCA-public site/lib/office-contact');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('SQLite: defaults, published contact fields, drafts excluded, new publication visible', async () => {
    await db.initialize();
    await db.run('INSERT INTO staff_roles(role_code,description) VALUES (?,?) ON CONFLICT DO NOTHING', ['admin','Administrator']);
    await db.run('INSERT INTO staff_accounts(staff_ref,auth_subject,email,first_name,last_name,role_code,account_status) VALUES (?,?,?,?,?,?,?)', ['TEST-ADMIN','test-subject','admin@example.org','Test','Admin','admin','active']);
    const actor = { staff_ref: 'TEST-ADMIN' };
    await db.run('INSERT INTO pages(slug) VALUES (?) ON CONFLICT DO NOTHING', ['contact']);
    await db.run('UPDATE pages SET published_revision_no=NULL WHERE slug=?', ['contact']);
    assert.deepEqual(await office.publishedOffice(db), office.defaults);
    const [{ n }] = await db.all('SELECT coalesce(max(revision_no),0) AS n FROM page_revisions WHERE slug=?', ['contact']);
    const version = Number(n) + 1;
    const values = {
        officeAddress: 'New road\nHoniara', officeEmail: 'test@example.org',
        officePhone1: '+677 123', officePhone2: '+677 456', officeHours: 'Monday–Thursday\n8 AM–4 PM',
    };
    for (const rev of [version, version + 1]) {
        await db.run('INSERT INTO page_revisions(slug,revision_no,title,created_by,created_at,published_by,published_at) VALUES (?,?,?,?,?,?,?)',
            ['contact', rev, 'Contact', actor.staff_ref, '2026-12-03', rev === version ? actor.staff_ref : null, rev === version ? '2026-12-03' : null]);
        for (const [name, key] of Object.entries(office.fields)) {
            await db.run('INSERT INTO page_sections(slug,revision_no,section_key,body,display_order) VALUES (?,?,?,?,?)',
                ['contact', rev, key, rev === version ? values[name] : 'Draft ' + values[name], 1]);
        }
    }
    await db.run('UPDATE pages SET published_revision_no=? WHERE slug=?', [version, 'contact']);
    assert.deepEqual(await office.publishedOffice(db), values);
    await db.run('UPDATE page_revisions SET published_by=?,published_at=? WHERE slug=? AND revision_no=?', [actor.staff_ref, '2026-12-04', 'contact', version+1]);
    await db.run('UPDATE pages SET published_revision_no=? WHERE slug=?', [version+1, 'contact']);
    assert.equal((await office.publishedOffice(db)).officeHours, 'Draft ' + values.officeHours);
    assert.equal(office.fromSections([{section_key: office.fields.officeEmail, body: values.officeEmail}]).officeHours, office.defaults.officeHours);
});

test('editor read and publish: new field included in revision, draft does not move pointer', async () => {
    const calls = [];
    const tx = {
        all: async sql => {
            if (sql.includes('jsonb_object_agg')) return [];
            if (sql.includes('SELECT staff_ref')) return [{staff_ref:'ADMIN'}];
            return [];
        },
        run: async (sql, args) => { calls.push({sql,args}); },
    };
    const fake = {...tx, transaction: async fn => fn(tx)};
    const mod = {exports:{}};
    vm.runInNewContext(read('srca-admin 7/aurora-home.js'), {
        module:mod, require: name => name.endsWith('/db') ? fake : name.endsWith('/office-contact') ? office : {configured:false},
    });
    const editor = mod.exports;
    const {draft} = await editor.read(fake,'contact');
    assert.equal(draft.officeHours, office.defaults.officeHours);
    const content = {...draft, officeHours:'Weekdays 8 AM–4 PM'};
    for (const publish of [false,true]) {
        calls.length = 0;
        const response = await editor.save({revision:0,content}, 'editor', publish, (code,body)=>({code,body}), 'contact','ADMIN');
        assert.equal(response.code,200);
        assert(calls.some(c=>c.sql.includes('INSERT INTO page_sections') && c.args.includes('editor-office-hours') && c.args.includes(content.officeHours)));
        assert.equal(calls.some(c=>c.sql.includes('UPDATE pages SET published_revision_no')),publish);
    }
});

test('both public templates use shared fields and hours preserve multiline display', () => {
    const contact = read('SRCA-public site/views/contact.ejs');
    const footer = read('SRCA-public site/views/partials/footer.ejs');
    for (const name of Object.keys(office.fields).filter(n=>n !== 'officeHours')) {
        assert(contact.includes(`data-office-field="${name}"`));
        assert(footer.includes(`data-office-field="${name}"`));
        assert(contact.includes(`office.${name}`));
        assert(footer.includes(`office.${name}`));
    }
    assert(contact.includes("include('partials/office-hours')"));
    assert(footer.includes("include('office-hours')"));
    assert.match(read('SRCA-public site/views/partials/office-hours.ejs'), /<%= office.officeHours %>/);
    assert.match(read('SRCA-public site/public/styles.css'), /\.office-hours\s*\{\s*white-space: pre-line/);
});
test('editor preview updates both copies of each contact field', () => {
    const source = read('srca-admin 7/public/content-editor.js');
    const selectors = source.slice(source.indexOf('const selectors ='), source.indexOf('let previewReady'));
    const fn = source.slice(source.indexOf('function syncPreview()'), source.indexOf("preview.addEventListener('load'"));
    const nodes = Object.fromEntries(Object.keys(office.fields).map(name => [name, [0, 1].map(() => ({dataset:{},style:{},tagName:'P'}))]));
    const values = {...office.defaults, officeHours:'New hours\nLocal time', officeEmail:'new@example.org', officePhone1:'+677 999'};
    const ctx = {
        previewReady:true, page:'contact', fields:{},
        form:{elements:{namedItem:name => values[name] === undefined ? null : {value:values[name]}}},
        preview:{contentDocument:{querySelectorAll:sel=>nodes[sel.split('"')[1]]}},
    };
    vm.runInNewContext(selectors + fn + 'syncPreview();', ctx);
    for (const [name, copies] of Object.entries(nodes)) {
        for (const node of copies) {
            assert.equal(node.textContent,values[name]);
            assert.equal(node.dataset.srcaEditable,name);
        }
    }
    assert.equal(nodes.officeEmail[1].href,'mailto:new@example.org');
    assert.equal(nodes.officePhone1[1].href,'tel:+677999');
});
test.after(async ()=>{await db.close();fs.rmSync(tmp,{recursive:true,force:true});});
