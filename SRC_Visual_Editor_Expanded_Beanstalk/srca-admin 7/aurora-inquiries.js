// Read inquiry snapshots, preserve original submissions, apply staff corrections and reject stale
// edits.
// Shared PostgreSQL CRM. Each inquiry has its own submitted identity;
// the contacts table remains a stable, email-keyed relationship directory.
const crypto = require('node:crypto');
const db = require('../SRCA-public site/lib/db');
const submissions = require('../SRCA-public site/lib/submissions');
const publicData = require('../SRCA-public site/lib/public-data');
const statusCodes = Object.freeze({
    New: 'new',
    Contacted: 'contacted',
    'In-conversation': 'in_conversation',
    'Partner/Donor': 'partner_donor',
    Closed: 'closed',
});
const statuses = Object.keys(statusCodes);
const displayStatus = value => {
    const code = String(value || 'new').toLowerCase().replace(/[\s\/-]+/g, '_');
    return statuses.find(label => statusCodes[label] === code) || value;
};
const contactFields = ['first', 'last', 'phone', 'country', 'state', 'org', 'role'];
const clean = (value, limit) => typeof value === 'string' && value.trim().length <= limit
    ? value.trim() : null;
const fail = (status, message) => Object.assign(new Error(message), { status });
// Catalog labels and values are taken from the same tables as the public form.
async function choices() {
    const { types, pillars, support } = await publicData.lists();
    return {
        types: types.map(t => ({ code: t.inquiry_type_code, label: t.label })),
        pillars: pillars.map(p => ({ code: p.pillar_code, label: p.name })),
        support: support.map(s => ({ code: s.support_type_code, label: s.label })),
        countries: submissions.countries,
        ranges: submissions.ranges,
    };
}
function present(row) {
    // Do not fill an explicitly blank optional field from another submission.
    // Legacy rows lack an exact snapshot, so identify their fallback clearly.
    const identity = row.contact_details || row.submitted_details || {
        first: row.first_name, last: row.last_name, phone: row.phone,
        country: row.country, state: row.state_or_province,
        org: row.organization_name, role: row.organization_role,
    };
    const details = Object.fromEntries(contactFields.map(key => [key, identity[key] ?? '']));
    Object.assign(details, {
        email: row.email, type: row.inquiry_type_code,
        range: row.giving_range ?? '', university: row.university ?? '',
        program: row.program ?? '', message: row.message,
        pillars: row.pillar_codes, support: row.support_codes,
        news: row.newsletter_opt_in, consent: row.consent_to_contact,
        source: row.source_page,
    });
    const status = displayStatus(row.status);
    return {
        id: row.inquiry_ref, name: `${details.first} ${details.last}`.trim(),
        email: row.email, type: row.type_label || row.inquiry_type_code,
        typeCode: row.inquiry_type_code, pillar: row.pillar_names || '',
        support: row.support_names || '',
        owner: (row.owner_name ?? row.linked_owner) || 'Unassigned',
        status, overdue: Boolean(row.overdue && status !== 'Closed'),
        notes: row.notes, additionalContacts: row.additional_contacts,
        details, original: row.submitted_details, legacyIdentity: !row.submitted_details,
        correctedIdentity: Boolean(row.contact_details), revision: row.edit_revision,
        inquiries: [{ message: row.message, pillar: row.pillar_names, date: row.submitted_at }],
    };
}
// Build the staff inquiry list from original submissions and authorized corrections.
async function listInquiries() {
    const rows = await db.all(`
        SELECT i.inquiry_ref, i.email, i.inquiry_type_code, i.giving_range,
               i.university, i.program, i.message, i.newsletter_opt_in,
               i.consent_to_contact, i.source_page, i.submitted_at,
               i.submitted_details, i.contact_details, i.owner_name, i.edit_revision,
               c.first_name, c.last_name, c.phone, c.country, c.state_or_province,
               o.name AS organization_name, oc.organization_role,
               t.label AS type_label,
               coalesce(f.current_status, 'new') AS status,
               coalesce(f.overdue, false) AS overdue,
               nullif(concat_ws(' ', s.first_name, s.last_name), '') AS linked_owner,
               coalesce(p.names, '') AS pillar_names,
               coalesce(p.codes, ARRAY[]::text[]) AS pillar_codes,
               coalesce(sp.names, '') AS support_names,
               coalesce(sp.codes, ARRAY[]::text[]) AS support_codes,
               coalesce(n.notes, '[]'::jsonb) AS notes,
               coalesce(ac.people, '[]'::jsonb) AS additional_contacts
        FROM inquiries i
        JOIN contacts c ON c.email = i.email
        JOIN inquiry_types t USING (inquiry_type_code)
        LEFT JOIN organizations o ON o.organization_key = i.organization_key
        LEFT JOIN organization_contacts oc
            ON oc.organization_key = i.organization_key AND oc.email = i.email
        LEFT JOIN inquiry_follow_up_view f USING (inquiry_ref)
        LEFT JOIN staff_accounts s ON s.staff_ref = i.assigned_staff_ref
        LEFT JOIN LATERAL (
            SELECT string_agg(p.name, ', ' ORDER BY p.name) AS names,
                   array_agg(p.pillar_code ORDER BY p.name) AS codes
            FROM inquiry_pillars ip JOIN pillars p USING (pillar_code)
            WHERE ip.inquiry_ref = i.inquiry_ref
        ) p ON true
        LEFT JOIN LATERAL (
            SELECT string_agg(st.label, ', ' ORDER BY st.label) AS names,
                   array_agg(st.support_type_code ORDER BY st.label) AS codes
            FROM inquiry_support_types ist JOIN support_types st USING (support_type_code)
            WHERE ist.inquiry_ref = i.inquiry_ref
        ) sp ON true
        LEFT JOIN LATERAL (
            SELECT jsonb_agg(jsonb_build_object('text', note, 'date', created_at)
                             ORDER BY note_no DESC) AS notes
            FROM inquiry_notes WHERE inquiry_ref = i.inquiry_ref
        ) n ON true
        LEFT JOIN LATERAL (
            SELECT jsonb_agg(jsonb_build_object('name', concat_ws(' ', a.first_name, a.last_name),
                             'email', a.email) ORDER BY a.email) AS people
            FROM inquiry_contacts ic JOIN contacts a USING (email)
            WHERE ic.inquiry_ref = i.inquiry_ref
        ) ac ON true
        ORDER BY i.submitted_at DESC, i.inquiry_ref
    `);
    return rows.map(present);
}
// Serialize edits on the inquiry row; a stale browser must refresh instead
// of silently overwriting another staff member's changes.
async function updateInquiry(ref, input, staffRef) {
    if (!input || !Number.isSafeInteger(input.revision) || input.revision < 0) {
        throw fail(400, 'Refresh the inquiry before saving changes.');
    }
    if (!['assignment', 'details', 'note'].includes(input.action)) {
        throw fail(400, 'Choose a supported inquiry edit.');
    }
    return db.transaction(async (tx) => {
        const [row] = await tx.all(`
            SELECT i.*, coalesce(f.current_status, 'new') AS current_status,
                   nullif(concat_ws(' ', s.first_name, s.last_name), '') AS linked_owner
            FROM inquiries i LEFT JOIN inquiry_follow_up_view f USING (inquiry_ref)
            LEFT JOIN staff_accounts s ON s.staff_ref = i.assigned_staff_ref
            WHERE i.inquiry_ref = ? FOR UPDATE OF i
        `, [ref]);
        if (!row)
            throw fail(404, 'Inquiry not found.');
        if (row.edit_revision !== input.revision) {
            throw fail(409, 'Another staff member changed this inquiry. Refresh before editing again.');
        }
        if (input.action === 'assignment') {
            const owner = clean(input.owner, 120);
            if (owner === null || !Object.hasOwn(statusCodes, input.status)) {
                throw fail(400, 'Enter an owner of up to 120 characters and choose a valid status.');
            }
            const previousOwner = (row.owner_name ?? row.linked_owner) || '';
            if (owner !== previousOwner) {
                // Free-text assignment is a CRM label, not an authorization grant.
                await tx.run(`UPDATE inquiries SET owner_name = ?, assigned_staff_ref = NULL,
                    assigned_at = CASE WHEN ? = '' THEN NULL ELSE now() END WHERE inquiry_ref = ?`, [owner,
                    owner,
                    ref]);
            }
            if (input.status !== displayStatus(row.current_status)) {
                await tx.run(`INSERT INTO inquiry_status_events
                    (inquiry_ref, event_no, status, changed_by, occurred_at)
                    SELECT ?, coalesce(max(event_no), 0) + 1, ?, ?, now()
                    FROM inquiry_status_events WHERE inquiry_ref = ?`, [ref, statusCodes[input.status], staffRef, ref]);
            }
        }
        else if (input.action === 'note') {
            const note = clean(input.note, 1500);
            if (!note)
                throw fail(400, 'Enter a note of up to 1,500 characters.');
            await tx.run(`INSERT INTO inquiry_notes (inquiry_ref, note_no, author, created_at, note)
                SELECT ?, coalesce(max(note_no), 0) + 1, ?, now(), ?
                FROM inquiry_notes WHERE inquiry_ref = ?`, [ref, staffRef, note, ref]);
        }
        else {
            await saveDetails(tx, row, input);
        }
        await tx.run('UPDATE inquiries SET edit_revision = edit_revision + 1 WHERE inquiry_ref = ?', [ref]);
        await tx.run(`INSERT INTO audit_events (event_ref, actor_ref, action, target_type, target_ref, occurred_at)
            VALUES (?, ?, ?, 'inquiry', ?, now())`, [crypto.randomUUID(), staffRef, 'inquiry_' + input.action, ref]);
        return { id: ref };
    });
}
// Persist corrected inquiry details separately from the original submitted snapshot.
async function saveDetails(tx, row, input) {
    const form = input.details;
    if (!form || typeof form !== 'object' || Array.isArray(form))
        throw fail(400, 'Missing inquiry details.');
    // Reuse the public form's catalog and validation rules. Never let a staff
    // correction fabricate newsletter opt-in or permission to contact.
    const lists = {
        types: await tx.all('SELECT inquiry_type_code FROM inquiry_types'),
        pillars: await tx.all('SELECT pillar_code FROM pillars'),
        support: await tx.all('SELECT support_type_code FROM support_types'),
    };
    const limits = {
        first: 100, last: 100, email: 254, country: 200, state: 120, phone: 45,
        org: 200, role: 200, type: 200, range: 200, university: 200, program: 200, message: 4000
    };
    if (Object.entries(limits).some(([key, max]) => clean(form[key], max) === null)
        || !Array.isArray(form.pillars) || !Array.isArray(form.support)) {
        throw fail(400, 'Check the inquiry fields and their length limits.');
    }
    const { v, errors } = submissions.parseInquiry({
        ...form, source: row.source_page,
        news: row.newsletter_opt_in ? 'yes' : ''
    }, lists);
    if (errors.length)
        throw fail(400, errors.join(' '));
    if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(v.email)) {
        throw fail(400, 'Enter a valid email address.');
    }
    if (v.email !== row.email) {
        if (input.confirmEmail !== true)
            throw fail(400, 'Confirm the corrected email address first.');
        const [reply] = await tx.all('SELECT reply_state FROM inquiry_ai WHERE inquiry_ref = ?', [row.inquiry_ref]);
        if (reply?.reply_state === 'sending')
            throw fail(409, 'A reply is being sent. Try again later.');
    }
    // Reuse shared relationships without rewriting another person's record.
    await tx.run(`INSERT INTO contacts (email, first_name, last_name, phone, country, state_or_province)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING`, [v.email,
    v.first,
    v.last,
    v.phone || null,
    v.country,
    v.state || null]);
    const org = v.org ? 'org-' + crypto.createHash('sha256').update(v.org.toLowerCase()).digest('hex').slice(0, 32) : null;
    if (org) {
        await tx.run('INSERT INTO organizations VALUES (?, ?) ON CONFLICT DO NOTHING', [org, v.org]);
        await tx.run('INSERT INTO organization_contacts VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [org,
            v.email,
            v.role]);
    }
    const identity = Object.fromEntries(contactFields.map(key => [key, v[key]]));
    const ref = row.inquiry_ref;
    await tx.run(`UPDATE inquiries SET contact_details = ?::jsonb, email = ?, inquiry_type_code = ?,
        organization_key = ?, giving_range = ?, university = ?, program = ?, message = ?
        WHERE inquiry_ref = ?`, [JSON.stringify(identity), v.email, v.type, org,
    ['donor', 'funder'].includes(v.type) ? v.range : null,
    v.type === 'university' ? v.university : null,
    v.type === 'university' ? v.program : null, v.message, ref]);
    // Replace only this inquiry's selections, atomically with the other edits.
    await tx.run('DELETE FROM inquiry_pillars WHERE inquiry_ref = ?', [ref]);
    for (const code of v.pillars)
        await tx.run('INSERT INTO inquiry_pillars VALUES (?, ?)', [ref, code]);
    await tx.run('DELETE FROM inquiry_support_types WHERE inquiry_ref = ?', [ref]);
    for (const code of v.support)
        await tx.run('INSERT INTO inquiry_support_types VALUES (?, ?)', [ref, code]);
}
module.exports = { listInquiries, updateInquiry, choices, statuses, present, displayStatus };
