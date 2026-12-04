// Regression coverage for the associated application behavior using local fixtures or simulated
// services; no live AWS writes.
// No AWS credentials, database connection or third-party packages required.
const assert = require('node:assert/strict');
const F = require('../public/report-fields');
const C = require('../public/photo-consent');
const [education, housing, wash, humanitarian] = F.categories;
const items = [
    { item: 'Books', quantity: 12, unit: '' },
    { item: 'Uniforms', quantity: 5, unit: 'sets' }
];
const school = {
    support: ['Books or supplies', 'Uniforms'], school: 'Example School',
    term: '2026', students: 15, items
};
assert.equal(F.currentVersion, 4);
assert(F.validate(education, school));
assert(F.fields(education, school).some(f => f.key === 'students' && f.label === 'Number of students supported'));
assert(F.fields(education, school).some(f => f.key === 'items' && f.items));
assert(!F.fields(education, school).some(f => ['item', 'quantity'].includes(f.key)));
assert(!F.validate(education, { ...school, items: [] }));
for (const quantity of ['', 0, -1, 1.5, 2147483648, '2', null]) {
    assert(!F.validate(education, { ...school, items: [{ item: 'Books', quantity, unit: '' }] }));
}
assert(!F.validate(education, { ...school, items: [{ item: ' ', quantity: 2, unit: '' }] }));
assert(!F.validate(education, { ...school, items: Array(31).fill(items[0]) }));
assert(!F.validate(education, { ...school, items: [null] }));
assert(F.validate(education, { ...school, support: ['Mentoring'], sessions: 2, items: undefined }));
assert(F.validate(education, { ...school, item: 'Books', quantity: 12, items: undefined }, 3));
assert(F.validate(education, { ...school, item: 'Books', quantity: 12, items: undefined }, 2));
assert(F.validate(education, {
    ...school,
    support: 'Books or supplies',
    item: 'Books',
    quantity: 12,
    items: undefined
}, 1));
assert(!F.validate(education, school, 5));
const materials = { aid: ['Materials delivery'], households: 2, status: 'In progress', items };
assert(F.validate(housing, materials));
assert(!F.validate(housing, { ...materials, items: undefined }));
assert(F.validate(housing, { ...materials, items: undefined }, 3));
assert(F.validate(housing, { aid: ['Assessment'], households: 1, status: 'Assessed' }));
assert(F.validate(wash, { activity: ['Inspection'], components: ['Sink'], condition: 'Fully working', reach: 'No' }));
const aid = { aid: ['Food'], households: 2, status: 'Completed', items: [{ item: 'Rice', quantity: 5, unit: 'bags' }] };
assert(F.validate(humanitarian, aid));
assert(!F.validate(humanitarian, { ...aid, items: [{ ...aid.items[0], unit: '' }] }));
assert(F.validate(humanitarian, { aid: ['Food'], status: 'Planned' }));
console.log('Batch 3 item lists, labels, conditional rules, and versions 1–3: PASS');
const jpeg = 'data:image/jpeg;base64,AA=='; // placeholder bytes; tests validate the existing wire format only
const timestamp = '2026-12-03T20:00:00.000Z';
const adult = { person: 'Adult Example', role: 'self', guardian: '' };
const minor = { person: 'Child A', role: 'guardian', guardian: 'Guardian Example' };
const photo = { ...C.newPhoto(jpeg), consentEntries: [adult, minor], confirmed: true, consentAt: timestamp };
assert(C.validate(photo, 4));
assert.deepEqual(C.consentRows(photo, 4), [
    { person: 'Adult Example', giver: 'Adult Example', role: 'self' },
    { person: 'Child A', giver: 'Guardian Example', role: 'guardian' }
]);
const exempt = C.forSubmission({ ...photo, consentMode: 'no-people' });
assert(C.validate(exempt, 4));
assert.deepEqual(exempt.consentEntries, []);
assert.deepEqual(C.consentRows(exempt, 4), []);
for (const invalid of [
    { ...exempt, confirmed: false }, { ...exempt, consentEntries: [adult] },
    { ...photo, policyVersion: 'unknown' }, { ...photo, consentAt: null },
    { ...photo, consentMode: 'anything' }, { ...photo, consentEntries: [] },
    { ...photo, consentEntries: [{ ...minor, guardian: ' ' }] },
    { ...photo, consentEntries: [{ ...adult, guardian: 'Other' }] },
    { ...photo, consentEntries: Array(31).fill(adult) }, { ...photo, consentEntries: [null] },
    { ...photo, data: 'data:text/html;base64,AA==' }, { ...photo, data: 'data:image/jpeg;base64,' + 'A'.repeat(600000) }
])
    assert(!C.validate(invalid, 4));
const legacy = { data: jpeg, consent: 'Person A\nPerson B', confirmed: true, consentAt: timestamp };
for (const version of [undefined, 1, 2, 3]) {
    assert(C.validate(legacy, version));
    assert.equal(C.consentRows(legacy, version).length, 2);
    assert(!C.validate(exempt, version));
}
assert(!C.validate(legacy, 4));
console.log('Mixed adult/guardian consent, exemption, invalid inputs, and legacy consent: PASS');
