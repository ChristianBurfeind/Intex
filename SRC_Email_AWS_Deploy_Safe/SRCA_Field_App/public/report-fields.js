// Define category-specific fields and validate both legacy and current report formats.
(function(root) {
    // Descriptor helpers: select, number, text, and multiple choices.
    const S = (key, label, options) => ({ key, label, options });
    const N = (key, label) => ({ key, label, number: true });
    const T = (key, label) => ({ key, label });
    const M = (key, label, options) => ({ ...S(key, label, options), multi: true });
    const categories = [
        'Education Support',
        'Housing Repair/Improvement',
        'Clean Water and Sanitation (WASH)',
        'Humanitarian Assistance'
    ];
    const has = (value, choice) => Array.isArray(value) ? value.includes(choice) : value === choice;
    // Original version 1 and 2 definitions, retained for already-queued reports.
    function fields(category, details = {}, version = 2) {
        const choice = version === 1 ? S : M;
        switch (category) {
            case categories[0]:
                return [
                    choice('support', 'Support provided', [
                        'School fees', 'Uniforms', 'Books or supplies', 'Mentoring'
                    ]),
                    T('school', 'School or program'),
                    T('term', 'Term or school year'),
                    N('students', 'Students supported'),
                    ...(has(details.support, 'School fees') ?
                        [N('fees', 'Students whose fees were covered')] : []),
                    ...(['Uniforms', 'Books or supplies'].some(x => has(details.support, x)) ?
                        [T('item', 'Item distributed'), N('quantity', 'Quantity distributed')] : []),
                    ...(has(details.support, 'Mentoring') ? [N('sessions', 'Sessions held')] : [])
                ];
            case categories[1]:
                return [
                    choice('aid', 'Aid provided', ['Assessment', 'Repair', 'Rebuilding', 'Materials delivery']),
                    N('households', 'Households assisted'),
                    S('status', 'Work status', ['Assessed', 'In progress', 'Completed', 'Blocked']),
                    ...(['Repair', 'Rebuilding'].some(x => has(details.aid, x)) ?
                        [M('work', 'Work performed', ['Roof',
                            'Walls',
                            'Floors',
                            'Structural reinforcement',
                            'Other'])] : []),
                    ...(details.status === 'Completed' ?
                        [N('repaired', 'Homes repaired'), N('rebuilt', 'Homes rebuilt')] :
                        details.status === 'Blocked' ? [T('blocked', 'What prevented completion?')] : [])
                ];
            case categories[2]:
                return [
                    choice('activity', 'Visit activity', ['Installation', 'Inspection', 'Repair']),
                    M('components', 'Components worked on or checked', ['Water tank', 'Toilet', 'Shower', 'Sink']),
                    S('condition', 'Station condition', ['Fully working', 'Partially working', 'Out of service']),
                    ...(has(details.activity, 'Installation') ? [N('stations', 'Stations completed this visit')] : []),
                    ...(['Inspection', 'Repair'].some(x => has(details.activity, x)) ?
                        [T('issue', 'Issue found'), T('action', 'Action taken')] : []),
                    S('reach', 'Reporting reach?', ['No', 'Yes']),
                    ...(details.reach === 'Yes' ?
                        [N('people', 'People served'), S('certainty', 'Count type', ['Confirmed', 'Estimated'])] : [])
                ];
            case categories[3]:
                return [
                    choice('aid', 'Aid provided', ['Food', 'Emergency supplies', 'Other']),
                    ...(version !== 1 && has(details.aid, 'Other') ?
                        [{ ...T('otherAid', 'Describe other assistance'), max: 120 }] : []),
                    N('households', 'Households assisted'),
                    S('status', 'Delivery status', ['Planned', 'Partial', 'Completed']),
                    ...(['Partial', 'Completed'].includes(details.status) ?
                        [{ key: 'items', label: 'Items distributed', items: true }] : []),
                    ...(details.status === 'Partial' ? [T('needed', 'What is still needed?')] : [])
                ];
            default:
                return [];
        }
    }
    // Shared validation checks. Quantities must be positive whole numbers;
    // other counts may be zero. Optional units are introduced only in version 4.
    function validValue(field, value) {
        if (field.optional && (value == null || value === ''))
            return true;
        if (field.items) {
            return Array.isArray(value) && value.length > 0 && value.length <= 30 &&
                value.every(item => item && typeof item.item === 'string' && item.item.trim() &&
                    item.item.length <= 200 && Number.isSafeInteger(item.quantity) &&
                    item.quantity > 0 && item.quantity <= 2147483647 &&
                    typeof item.unit === 'string' && item.unit.length <= 200 &&
                    (field.unitRequired === false || Boolean(item.unit.trim())));
        }
        if (field.multi) {
            return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length &&
                value.every(item => field.options.includes(item));
        }
        if (field.options)
            return field.options.includes(value);
        if (field.number)
            return Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
        return typeof value === 'string' && value.trim().length > 0 && value.length <= (field.max || 200);
    }
    // Version 3 introduced the conditional-field rules; version 4 adds item lists.
    // Keep the old rules available for reports already saved offline.
    const currentVersion = 4;
    const supportedVersions = [1, 2, 3, 4];
    function versionThreeFields(category, details = {}, version = currentVersion) {
        const result = fields(category, details, version);
        if (version < 3)
            return result;
        switch (category) {
            case categories[1]: {
                const repair = has(details.aid, 'Repair');
                const rebuild = has(details.aid, 'Rebuilding');
                return result.filter(field => (field.key !== 'repaired' || repair) &&
                    (field.key !== 'rebuilt' || rebuild))
                    .map(field => field.key === 'work' ? { ...field, label: 'Work areas involved' } : field);
            }
            case categories[2]: {
                const working = details.condition === 'Fully working';
                const inspected = has(details.activity, 'Inspection');
                const repaired = has(details.activity, 'Repair');
                const showIssue = !working && Boolean(details.condition);
                const filtered = result.filter(field => !['issue', 'action'].includes(field.key));
                const reachIndex = filtered.findIndex(field => field.key === 'reach');
                const followUp = [];
                if (showIssue)
                    followUp.push(T('issue', 'What is not working?'));
                if (working && inspected)
                    followUp.push({ ...T('issue', 'Issue found, if any'), optional: true });
                if (showIssue || repaired || (working && inspected))
                    followUp.push({ ...T('action', 'Action taken, if any'), optional: true });
                filtered.splice(reachIndex, 0, ...followUp);
                return filtered;
            }
            case categories[3]: {
                const filtered = result.filter(field => field.key !== 'households');
                if (['Partial', 'Completed'].includes(details.status)) {
                    const statusIndex = filtered.findIndex(field => field.key === 'status');
                    filtered.splice(statusIndex + 1, 0, N('households', 'Households assisted'));
                }
                return filtered;
            }
            default:
                return result;
        }
    }
    // Labels clarify what is being counted without changing database keys or historical values.
    const clearerLabels = {
        support: 'What education support was provided?',
        school: 'Name of school or program',
        term: 'School term or year',
        students: 'Number of students supported',
        fees: 'Number of students whose school fees were covered',
        sessions: 'Number of mentoring sessions held',
        aid: 'What assistance was provided?',
        households: 'Number of households assisted',
        work: 'Which areas of the home were worked on?',
        repaired: 'Number of homes repaired',
        rebuilt: 'Number of homes rebuilt',
        activity: 'What work was done during this visit?',
        components: 'Which components were worked on or checked?',
        condition: 'Current condition of the sanitation station',
        stations: 'Number of stations completed during this visit',
        reach: 'Do you have a count of people served?',
        people: 'Number of people served',
        certainty: 'Is the count confirmed or estimated?',
        otherAid: 'Describe the other assistance provided',
        needed: 'What supplies or assistance are still needed?'
    };
    // The same field descriptors drive both the mobile UI and server validation.
    function currentFields(category, details = {}, version = currentVersion) {
        const result = versionThreeFields(category, details, version);
        if (version < 4)
            return result;
        const itemList = { key: 'items', label: 'Items distributed', items: true, unitRequired: false };
        let updated = result;
        if (category === categories[0] && result.some(field => field.key === 'item')) {
            updated = result.flatMap(field => field.key === 'item' ? [itemList] :
                field.key === 'quantity' ? [] : [field]);
        }
        if (category === categories[1] && has(details.aid, 'Materials delivery')) {
            // Materials delivery is a completed activity even if the repair is not complete.
            updated = [...updated, { ...itemList, label: 'Materials delivered' }];
        }
        return updated.map(field => ({ ...field, label: clearerLabels[field.key] || field.label }));
    }
    // Validate by the format that the report was created with, not the currently
    // installed app version. This is essential for preserving the offline queue.
    function validateCurrent(category, details, version = currentVersion) {
        if (!supportedVersions.includes(version) || !categories.includes(category) ||
            !details || typeof details !== 'object')
            return false;
        if (version >= 3 && category === categories[0] &&
            has(details.support, 'School fees') && details.fees > details.students)
            return false;
        return currentFields(category, details, version).every(field => validValue(field, details[field.key]));
    }
    const api = { categories, fields: currentFields, validate: validateCurrent, currentVersion, supportedVersions };
    if (typeof module !== 'undefined')
        module.exports = api;
    else
        root.ReportFields = api;
})(globalThis);
