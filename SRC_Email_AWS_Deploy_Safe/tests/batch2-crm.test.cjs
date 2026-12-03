// Regression coverage for the associated application behavior using local fixtures or simulated
// services; no live AWS writes.
// Local tests: no AWS, SMTP, or live database access.
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srca-crm-'));
// Always force the temporary local database, even on a developer machine.
delete process.env.DATABASE_URL;
delete process.env.DB_HOST;
process.env.NODE_ENV = 'test';
process.env.LOCAL_DB = path.join(tmp, 'test.sqlite');
const db = require('../SRCA-public site/lib/db');
const submissions = require('../SRCA-public site/lib/submissions');
const publicData = require('../SRCA-public site/lib/public-data');
const crm = require('../srca-admin 7/aurora-inquiries');
const nav = require('../srca-admin 7/admin-nav');
const identity = {
    first: 'Second', last: 'Sender', email: 'same@example.org', country: 'United States',
    state: '', phone: '', org: '', role: '', type: 'other', range: '', university: '', program: '',
    message: 'Second message',
    pillars: ['education'],
    support: ['funding'],
    news: false,
    consent: true,
    source: '/contact'
};
const row = {
    inquiry_ref: 'INQ-01', email: identity.email, first_name: 'First', last_name: 'Sender', phone: '123',
    country: 'United States', state_or_province: 'Utah', inquiry_type_code: 'other', type_label: 'Other',
    message: identity.message, pillar_codes: ['education'], support_codes: ['funding'], pillar_names: 'Education',
    support_names: 'Funding', status: 'new', current_status: 'new', overdue: false, edit_revision: 0,
    newsletter_opt_in: false, consent_to_contact: true, source_page: '/contact', submitted_at: '2026-12-03', notes: [],
    additional_contacts: [], submitted_details: identity, contact_details: null, linked_owner: null, owner_name: null
};
test('actual SQLite: separate submissions with same email, explicit blanks, idempotent retry', async () => {
    await db.initialize();
    const catalog = await publicData.lists();
    const a = submissions.parseInquiry({ ...identity, first: 'First', phone: '123', state: 'Utah' }, catalog);
    const b = submissions.parseInquiry(identity, catalog);
    assert.deepEqual(a.errors, []);
    assert.deepEqual(b.errors, []);
    assert.equal(await submissions.saveInquiry(a.v, 'one'), true);
    assert.equal(await submissions.saveInquiry(b.v, 'two'), true);
    assert.equal(await submissions.saveInquiry(b.v, 'two'), false);
    const rows = await db.all('SELECT i.inquiry_ref,c.first_name,i.submitted_details FROM inquiries i JOIN contacts c USING(email) ORDER BY i.inquiry_ref');
    assert.equal(rows.length, 2);
    assert.equal(rows[1].first_name, 'First');
    const snap = JSON.parse(rows[1].submitted_details);
    assert.equal(snap.first, 'Second');
    assert.equal(snap.phone, '');
    assert.equal(snap.state, '');
});
test('presentation preserves submitted blanks and original snapshot; labels legacy records', () => {
    const item = crm.present(row);
    assert.equal(item.name, 'Second Sender');
    assert.equal(item.details.phone, '');
    assert.equal(item.details.state, '');
    assert.equal(item.legacyIdentity, false);
    assert.equal(crm.present({ ...row, submitted_details: null }).legacyIdentity, true);
    const changed = crm.present({
        ...row,
        contact_details: {
            ...identity,
            first: 'Corrected'
        },
        status: 'in_conversation',
        owner_name: 'Case Owner'
    });
    assert.equal(changed.name, 'Corrected Sender');
    assert.equal(changed.original.first, 'Second');
    assert.equal(changed.status, 'In-conversation');
    assert.equal(changed.owner, 'Case Owner');
    assert.deepEqual(crm.statuses, ['New', 'Contacted', 'In-conversation', 'Partner/Donor', 'Closed']);
    assert.equal(crm.displayStatus('Partner/Donor'), 'Partner/Donor');
});
test('transaction logic: assignment, notes, corrections, stale revision and invalid input', async () => {
    const originalTransaction = db.transaction;
    const writes = [];
    db.transaction = async (task) => task({
        all: async (sql) => {
            if (sql.includes('FOR UPDATE OF i'))
                return [row];
            if (sql.includes('FROM inquiry_types'))
                return [{ inquiry_type_code: 'other' }];
            if (sql.includes('FROM pillars'))
                return [{ pillar_code: 'education' }];
            if (sql.includes('FROM support_types'))
                return [{ support_type_code: 'funding' }];
            if (sql.includes('FROM inquiry_ai'))
                return [];
            throw new Error('Unexpected query: ' + sql);
        },
        run: async (sql, args) => { writes.push({ sql, args }); },
    });
    try {
        await crm.updateInquiry(row.inquiry_ref, {
            action: 'assignment',
            revision: 0,
            owner: 'Jane Doe',
            status: 'In-conversation'
        }, 'staff-1');
        assert.ok(writes.some(x => x.sql.includes('owner_name') && x.args[0] === 'Jane Doe'));
        assert.ok(writes.some(x => x.sql.includes('inquiry_status_events') && x.args[1] === 'in_conversation'));
        assert.ok(writes.some(x => x.sql.includes('audit_events')));
        writes.length = 0;
        await crm.updateInquiry(row.inquiry_ref, { action: 'note', revision: 0, note: 'Called today' }, 'staff-1');
        assert.ok(writes.some(x => x.sql.includes('INSERT INTO inquiry_notes')));
        writes.length = 0;
        await crm.updateInquiry(row.inquiry_ref, {
            action: 'details',
            revision: 0,
            details: {
                ...identity,
                first: 'Corrected'
            }
        }, 'staff-1');
        const correction = writes.find(x => x.sql.includes('contact_details ='));
        assert.equal(JSON.parse(correction.args[0]).first, 'Corrected');
        assert.ok(!correction.sql.includes('submitted_details'));
        assert.ok(writes.some(x => x.sql.includes('DELETE FROM inquiry_pillars')));
        assert.ok(writes.some(x => x.sql.includes('DELETE FROM inquiry_support_types')));
        writes.length = 0;
        await assert.rejects(crm.updateInquiry(row.inquiry_ref, {
            action: 'assignment',
            revision: 1,
            owner: 'X',
            status: 'New'
        }, 'staff-1'), { status: 409 });
        await assert.rejects(crm.updateInquiry(row.inquiry_ref, {
            action: 'assignment',
            revision: 0,
            owner: 'X',
            status: 'Unknown'
        }, 'staff-1'), { status: 400 });
        await assert.rejects(crm.updateInquiry(row.inquiry_ref, {
            action: 'details',
            revision: 0,
            details: {
                ...identity,
                email: 'new@example.org'
            }
        }, 'staff-1'), { status: 400 });
        assert.equal(writes.length, 0);
    }
    finally {
        db.transaction = originalTransaction;
    }
});
test('shared sidebar preserves links and role restrictions', () => {
    const pages = ['/admin', '/admin/content', '/admin/field-review', '/admin/staff', '/admin/listings'];
    for (const page of pages) {
        const html = nav.renderNavigation(page, 'open', { role: 'admin' }, { review: true });
        for (const link of [...pages, '/admin?view=open', '/admin?view=partners', '/admin?view=overdue', '/contact']) {
            assert.ok(html.includes(`href="${link}"`));
        }
        assert.equal((html.match(/aria-current="page"/g) || []).length, 1);
    }
    const viewer = nav.renderNavigation('/admin', 'all', { role: 'viewer' }, { review: false });
    assert.ok(!viewer.includes('href="/admin/staff"'));
    assert.ok(!viewer.includes('href="/admin/field-review"'));
});
test.after(async () => {
    await db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
});
