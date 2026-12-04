// Regression coverage for the associated application behavior using local fixtures or simulated
// services; no live AWS writes.
const assert = require('node:assert/strict');
const ReportFields = require('../public/report-fields');
const { categories: c } = ReportFields;
// These assertions describe version 3 and earlier, including old queued records.
const fields = (category, details, version = 3) => ReportFields.fields(category, details, version);
const validate = (category, details, version = 3) => ReportFields.validate(category, details, version);
const education = {
    support: ['School fees',
        'Books or supplies',
        'Mentoring'],
    school: 'School',
    term: '2026',
    students: 10,
    fees: 5,
    item: 'Books',
    quantity: 8,
    sessions: 2
};
assert(validate(c[0], education));
assert(!validate(c[0], { ...education, fees: undefined }));
assert(validate(c[0], { ...education, support: 'School fees' }, 1));
assert(!validate(c[0], { ...education, support: 'School fees' }));
assert(validate(c[1], {
    aid: ['Repair',
        'Materials delivery'],
    households: 2,
    status: 'Completed',
    work: ['Roof'],
    repaired: 1,
    rebuilt: 0
}));
assert(validate(c[2], {
    activity: ['Installation',
        'Inspection'],
    components: ['Sink'],
    condition: 'Fully working',
    stations: 1,
    issue: 'Leak',
    action: 'Fixed',
    reach: 'No'
}));
const aid = {
    aid: ['Food',
        'Other'],
    otherAid: 'Blankets',
    households: 2,
    status: 'Partial',
    items: [{
        item: 'Rice',
        quantity: 2,
        unit: 'bags'
    }],
    needed: 'More rice'
};
assert(validate(c[3], aid));
assert(!validate(c[3], { ...aid, otherAid: '' }));
assert(!validate(c[3], { ...aid, otherAid: 'x'.repeat(121) }));
assert(!fields(c[3], { ...aid, aid: ['Food'] }).some(f => f.key === 'otherAid'));
assert(!validate(c[3], { ...aid, aid: ['Food', 'Food'] }));
console.log('Report field tests passed');
const inspection = { activity: ['Inspection'], components: ['Sink'], condition: 'Fully working', reach: 'No' };
assert(validate(c[2], inspection));
assert(!validate(c[2], inspection, 2));
assert(!validate(c[2], { ...inspection, condition: 'Out of service' }));
assert(validate(c[2], { ...inspection, condition: 'Out of service', issue: 'Tank outlet blocked' }));
assert(!validate(c[2], { ...inspection, reach: 'Yes', people: 3 }));
assert(validate(c[2], { ...inspection, reach: 'Yes', people: 3, certainty: 'Estimated' }));
assert(validate(c[1], { aid: ['Assessment'], households: 1, status: 'Completed' }));
assert(validate(c[1], { aid: ['Repair'], households: 1, status: 'Completed', work: ['Roof'], repaired: 1 }));
assert(!validate(c[1], { aid: ['Repair'], households: 1, status: 'Completed', work: ['Roof'] }));
assert(validate(c[3], { aid: ['Food'], status: 'Planned' }));
assert(!validate(c[3], { aid: ['Food'], status: 'Completed' }));
assert(!validate(c[0], { ...education, fees: 11 }));
assert(validate(c[0], { ...education, fees: 11 }, 2));
console.log('Conditional report checks passed');
