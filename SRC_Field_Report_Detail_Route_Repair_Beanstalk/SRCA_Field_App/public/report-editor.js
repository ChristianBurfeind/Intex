// Build the shared report detail and correction interface using DOM controls rather than interpolating
// untrusted markup.
/* Shared, DOM-based report viewer and correction form. Never interpret report text as HTML. */
(function(root) {
    'use strict';
    // Create a DOM element and populate text through DOM properties rather than HTML interpolation.
    function node(tag, text, parent) {
        const el = document.createElement(tag);
        if (text != null)
            el.textContent = String(text);
        if (parent)
            parent.append(el);
        return el;
    }
    function button(parent, text, action) {
        const el = node('button', text, parent);
        el.type = 'button';
        el.onclick = action;
        return el;
    }
    const names = {
        date: 'Visit date', note: 'Visit notes', type: 'Report type', projectName: 'Project / business',
        category: 'Category', people: 'People served', employees: 'Employees', hours: 'Hours worked',
        revenue: 'Monthly revenue (SBD)', month: 'Reporting month', fieldWorkers: 'Field workers present',
        latitude: 'Latitude', longitude: 'Longitude', savedAt: 'Saved on device', consentAt: 'Consent recorded at',
        consentMode: 'Consent type', consentEntries: 'People and guardians', policyVersion: 'Policy version',
        consentRecords: 'Stored consent records',
        withdrawn_at: 'Consent withdrawn at',
        reportVersion: 'Report format'
    };
    const privateKeys = new Set(['data', 'storageKey', 'sha256', 'submissionHash', 'editRequestId', 'editRequestHash']);
    const sectionNames = {gps: 'Location', details: 'Visit details', consent: 'Consent', metadata: 'Additional information',
        photos: 'Photographs', review: 'Review information'};
    const extraNames = {accuracy: 'Accuracy (meters)', capturedAt: 'Captured at', reach: 'Reached people',
        activity: 'Activities', condition: 'Condition', components: 'Components', certainty: 'Confidence',
        issue: 'Issue observed', project: 'Project / business', status: 'Status', syncStatus: 'Sync status',
        recordedBy: 'Recorded by', visit_date: 'Visit date', submittedAt: 'Submitted at',
        support: 'Support provided', aid: 'Assistance provided', workers: 'Workers present'};
    function labelFor(key) {
        return names[key] || extraNames[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2')
            .replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
    }
    function hasContent(value) {
        return value !== null && value !== undefined && value !== '' &&
            (!Array.isArray(value) || value.length > 0) &&
            (typeof value !== 'object' || Array.isArray(value) ||
                Object.keys(value).some(key => !privateKeys.has(key) && hasContent(value[key])));
    }
    function scalar(parent, value) {
        if (Array.isArray(value)) {
            const ul = node('ul', null, parent);
            ul.className = 'report-value-list';
            value.forEach(item => {
                const li = node('li', null, ul);
                if (typeof item === 'object' && item !== null) display(li, item);
                else node('span', String(item), li);
            });
        } else if (typeof value === 'object' && value !== null) {
            display(parent, value);
        } else {
            node('span', typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value), parent);
        }
    }
    function display(parent, value) {
        if (!hasContent(value)) return node('p', 'Not provided', parent);
        if (typeof value !== 'object' || Array.isArray(value)) {
            const wrap = node('div', null, parent);
            wrap.className = 'report-simple-value';
            scalar(wrap, value);
            return wrap;
        }
        const grid = node('div', null, parent);
        grid.className = 'report-info-grid';
        Object.entries(value).filter(([key, val]) => !privateKeys.has(key) && hasContent(val)).forEach(([key, val]) => {
            const card = node('div', null, grid);
            card.className = 'report-info-item';
            node('div', labelFor(key), card).className = 'report-info-label';
            const content = node('div', null, card);
            content.className = 'report-info-value';
            scalar(content, val);
        });
        return grid;
    }
    function view(parent, payload, photoSource) {
        const section = node('section', null, parent);
        section.className = 'report-detail';
        if (!payload) {
            node('p', 'No stored details are available.', section);
            return section;
        }
        const { photos, ...details } = payload;
        const overview = {}, groups = {};
        Object.entries(details).filter(([key, val]) => !privateKeys.has(key) && hasContent(val)).forEach(([key, val]) => {
            if (val && typeof val === 'object' && !Array.isArray(val)) groups[key] = val;
            else overview[key] = val;
        });
        if (Object.keys(overview).length) {
            const block = node('section', null, section);
            block.className = 'report-section';
            node('h3', 'Report overview', block);
            display(block, overview);
        }
        Object.entries(groups).forEach(([key, val]) => {
            const block = node('section', null, section);
            block.className = 'report-section';
            node('h3', sectionNames[key] || labelFor(key), block);
            display(block, val);
        });
        const gallery = node('section', null, section);
        gallery.className = 'report-section';
        node('h3', 'Photos and consent', gallery);
        if (!photos?.length) node('p', 'No photographs attached to this version.', gallery);
        const photoGrid = node('div', null, gallery);
        photoGrid.className = 'report-photo-grid';
        (photos || []).forEach((photo, index) => {
            const card = node('article', null, photoGrid);
            card.className = 'report-photo-card';
            node('h4', 'Photo ' + (index + 1), card);
            const image = node('img', null, card);
            image.alt = 'Report photo ' + (index + 1);
            image.hidden = true;
            const msg = node('p', '', card);
            msg.setAttribute('role', 'status');
            // URL assignment is asynchronous: image errors do not throw in the click handler.
            image.addEventListener('load', () => { image.hidden = false; msg.textContent = ''; });
            image.addEventListener('error', () => { image.hidden = true; msg.textContent = 'Photo unavailable. The report and consent record are retained.'; });
            if (photo.data?.startsWith('data:image/jpeg;base64,')) {
                image.src = photo.data;
                image.hidden = false;
            } else if (photoSource) {
                button(card, 'Load private photo', async () => {
                    try {
                        msg.textContent = 'Loading private photo…';
                        image.hidden = true;
                        image.removeAttribute('src');
                        image.src = await photoSource(index);
                    } catch (error) { msg.textContent = error.message; }
                });
            }
            const metadata = Object.fromEntries(Object.entries(photo).filter(([key]) =>
                !privateKeys.has(key) && key !== 'data' && key !== 'url'));
            if (Object.keys(metadata).length) display(card, metadata);
        });
        return section;
    }
    // Use the original format's descriptors, including its conditional fields.
    // Submitted photo evidence and the report identity are intentionally read-only.
    function edit(parent, payload, onSave, onCancel) {
        const draft = structuredClone(payload);
        const form = node('form', null, parent);
        form.className = 'report-correction';
        node('h3', 'Edit report details', form);
        node('p', 'The original report ID, project, report type, photos and consent evidence are retained.', form);
        const controls = node('div', null, form);
        function input(host, label, value, kind, change, required = true) {
            const wrap = node('label', label, host);
            const el = node(kind === 'textarea' ? 'textarea' : 'input', null, wrap);
            if (kind !== 'textarea')
                el.type = kind;
            el.value = value ?? '';
            el.required = required;
            if (kind === 'number')
                el.step = 'any';
            el.oninput = () => change(kind === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value);
            return el;
        }
        function select(host, label, value, options, change) {
            const el = node('select', null, node('label', label, host));
            el.required = true;
            node('option', 'Select…', el).value = '';
            options.forEach(option => node('option', option, el).value = option);
            el.value = value ?? '';
            el.onchange = () => change(el.value);
            return el;
        }
        input(controls, 'Visit date', draft.date, 'date', v => draft.date = v);
        input(controls, 'Visit notes', draft.note, 'textarea', v => draft.note = v, false).maxLength = 500;
        input(controls, 'Latitude', draft.gps?.latitude, 'number', v => draft.gps = { ...draft.gps, latitude: v });
        input(controls, 'Longitude', draft.gps?.longitude, 'number', v => draft.gps = { ...draft.gps, longitude: v });
        if (draft.fieldWorkers != null)
            input(controls, 'Number of field workers present', draft.fieldWorkers, 'number', v => draft.fieldWorkers = v);
        const known = ReportFields.supportedVersions.includes(draft.reportVersion);
        const projectVisit = known && draft.type === 'Project visit';
        if (!projectVisit) {
            for (const key of ['people', 'employees', 'hours', 'revenue'])
                input(controls, names[key], draft[key], 'number', v => draft[key] = v);
            if (draft.month)
                input(controls, 'Reporting month', draft.month, 'month', v => draft.month = v);
        }
        const specific = node('div', null, controls);
        function renderFields() {
            specific.replaceChildren();
            const data = draft.details ||= {};
            for (const field of ReportFields.fields(draft.category, data, draft.reportVersion)) {
                const update = value => { data[field.key] = value; };
                if (field.items) {
                    const box = node('fieldset', null, specific);
                    node('legend', field.label, box);
                    const items = data[field.key] ||= [{ item: '', quantity: null, unit: '' }];
                    items.forEach((item, i) => {
                        input(box, 'Item ' + (i + 1), item.item, 'text', v => item.item = v).maxLength = 200;
                        input(box, 'Quantity', item.quantity, 'number', v => item.quantity = v);
                        input(box, 'Unit', item.unit, 'text', v => item.unit = v, field.unitRequired !== false).maxLength = 200;
                        button(box, 'Remove item', () => {
                            if (items.length > 1) {
                                items.splice(i, 1);
                                renderFields();
                            }
                        });
                    });
                    button(box, 'Add item', () => {
                        if (items.length < 30) {
                            items.push({ item: '', quantity: null, unit: '' });
                            renderFields();
                        }
                    });
                }
                else if (field.multi) {
                    const box = node('fieldset', null, specific);
                    node('legend', field.label, box);
                    for (const option of field.options) {
                        const wrap = node('label', null, box), check = node('input', null, wrap);
                        check.type = 'checkbox';
                        check.checked = (data[field.key] || []).includes(option);
                        node('span', option, wrap);
                        check.onchange = () => {
                            const values = new Set(data[field.key] || []);
                            if (check.checked)
                                values.add(option);
                            else
                                values.delete(option);
                            update([...values]);
                            renderFields();
                        };
                    }
                }
                else if (field.options)
                    select(specific, field.label, data[field.key], field.options, v => {
                        update(v);
                        renderFields();
                    });
                else
                    input(specific, field.label, data[field.key], field.number ? 'number' : 'text', update, !field.optional);
            }
        }
        if (projectVisit) {
            select(controls, 'Report category', draft.category, ReportFields.categories, v => {
                draft.category = v;
                draft.details = {};
                renderFields();
            });
            controls.append(specific);
            renderFields();
        }
        const status = node('p', '', form);
        status.setAttribute('role', 'alert');
        const save = node('button', 'Save correction', form);
        save.type = 'submit';
        button(form, 'Cancel', onCancel);
        form.onsubmit = async (event) => {
            event.preventDefault();
            if (projectVisit) {
                draft.details = Object.fromEntries(ReportFields.fields(draft.category, draft.details, draft.reportVersion).map(f => [f.key,
                draft.details[f.key]]));
                if (!ReportFields.validate(draft.category, draft.details, draft.reportVersion)) {
                    status.textContent = 'Complete all required category fields.';
                    return;
                }
                draft.people = draft.details.people ?? 0;
            }
            if (!draft.gps ||
                !Number.isFinite(draft.gps.latitude) ||
                Math.abs(draft.gps.latitude) > 90 ||
                !Number.isFinite(draft.gps.longitude) ||
                Math.abs(draft.gps.longitude) > 180 ||
                ['people', 'employees', 'hours', 'revenue'].some(k => !Number.isFinite(draft[k]) || draft[k] < 0) ||
                ['people',
                    'employees',
                    'fieldWorkers'].some(k => draft[k] != null &&
                        (!Number.isSafeInteger(draft[k]) ||
                            draft[k] < 0 ||
                            draft[k] > 2147483647))) {
                status.textContent = 'Check the location and numeric values.';
                return;
            }
            const changes = Object.fromEntries(['date',
                'note',
                'gps',
                'people',
                'employees',
                'hours',
                'revenue',
                'month',
                'fieldWorkers',
                'category',
                'details'].filter(k => draft[k] !== undefined).map(k => [k,
                    draft[k]]));
            save.disabled = true;
            try {
                await onSave(changes);
            }
            catch (error) {
                status.textContent = error.message;
                save.disabled = false;
            }
        };
        return form;
    }
    root.ReportEditor = { node, button, display, view, edit };
})(globalThis);
