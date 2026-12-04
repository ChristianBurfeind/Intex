// Coordinate the staff CRM browser interface, inquiry filters, editing, notes, and AI review controls.
const $ = (selector) => document.querySelector(selector);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const options = (items, selected) => items.map(item => '<option' + (item === selected ? ' selected' : '') + '>' + escapeHtml(item) + '</option>').join('');
// Centralize staff API requests and handle sign-in failures.
async function api(path, method = 'GET', data) {
    const response = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    });
    const result = await response.json();
    if (response.status === 401 && $('#rows'))
        location.assign('/staff-login');
    if (!response.ok)
        throw new Error(result.error);
    return result;
}
function submit(form, action, onSuccess, feedback) {
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = form.querySelector('button:not([type=button])');
        button.disabled = true;
        feedback.textContent = '';
        try {
            const result = await action(Object.fromEntries(new FormData(form)));
            await onSuccess(result);
        }
        catch (error) {
            feedback.textContent = error.message;
        }
        finally {
            button.disabled = false;
        }
    });
}
const inquiry = $('#inquiry-form');
if (inquiry)
    submit(inquiry, data => api('/api/inquiry', 'POST', data), () => {
        inquiry.reset();
        inquiry.querySelector('.error').textContent = 'Thank you. We received your inquiry.';
    }, inquiry.querySelector('.error'));
if ($('#rows'))
    initCrm().catch(error => $('#feedback').textContent = error.message);
// Attach the inquiry classification, draft and review actions to the detail view.
function mountInquiryAi(detail, contact) {
    detail.insertAdjacentHTML('beforeend', `<section class="entry" aria-label="Inquiry assistance">
    <h3>Inquiry assistance</h3>
    <p data-ai-status role="status">Loading suggestions…</p>
    <button type="button" data-ai-triage hidden>Generate triage</button>
    <div data-ai-review></div>
    <div data-ai-reply hidden>
      <button type="button" data-ai-draft>Generate draft reply</button>
      <label>Reply to <span data-ai-recipient></span><textarea data-ai-text rows="7" maxlength="4000"></textarea></label>
      <button type="button" data-ai-send>Approve and send reply</button>
    </div>
  </section>`);
    const find = selector => detail.querySelector(selector);
    const endpoint = '/api/contacts/' + encodeURIComponent(contact.id) + '/ai';
    const status = find('[data-ai-status]');
    const triage = find('[data-ai-triage]');
    const review = find('[data-ai-review]');
    const reply = find('[data-ai-reply]');
    const draft = find('[data-ai-draft]');
    const send = find('[data-ai-send]');
    const text = find('[data-ai-text]');
    find('[data-ai-recipient]').textContent = contact.email;
    let choices;
    let enabled;
    let busy = false;
    function show(record) {
        triage.hidden = !enabled || Boolean(record);
        reply.hidden = !record || Boolean(record.reply_state);
        draft.disabled = !enabled;
        review.replaceChildren();
        if (!record)
            return;
        const form = document.createElement('form');
        const heading = document.createElement('p');
        const suggestion = record.suggestion;
        const label = (items, code) => items.find(item => item.code === code)?.label || code || 'Unassigned';
        heading.textContent = 'AI suggested: ' + [
            label(choices.types, suggestion.type), label(choices.pillars, suggestion.pillar),
            suggestion.value + ' value', suggestion.spam ? 'Flagged as spam' : 'No spam flag',
            label(choices.staff, suggestion.owner)
        ].join(' · ');
        form.append(heading);
        const selected = record.reviewed || suggestion;
        const fields = [
            ['Type', 'type', choices.types], ['Pillar', 'pillar', choices.pillars],
            ['Likely value', 'value', choices.values.map(code => ({ code, label: code }))],
            ['Spam', 'spam', [{ code: 'false', label: 'No' }, { code: 'true', label: 'Yes' }]],
            ['Suggested owner', 'owner', [{ code: '', label: 'Unassigned' }, ...choices.staff]]
        ];
        for (const [title, key, items] of fields) {
            const field = document.createElement('label');
            const select = document.createElement('select');
            select.name = key;
            for (const item of items) {
                select.add(new Option(item.label, item.code, false, String(selected[key] ?? '') === item.code));
            }
            field.append(title, select);
            form.append(field);
        }
        const button = document.createElement('button');
        button.textContent = 'Save triage review';
        form.append(button);
        form.onsubmit = event => {
            event.preventDefault();
            const decision = Object.fromEntries(new FormData(form));
            decision.spam = decision.spam === 'true';
            decision.owner ||= null;
            perform(button, async () => {
                const result = await api(endpoint + '/review', 'POST', decision);
                show(result.record);
                status.textContent = 'Triage review saved.';
            });
        };
        review.append(form);
        if (record.reply_state) {
            status.textContent = record.reply_state === 'sent' ? 'Reply sent.' : 'Reply delivery needs verification.';
        }
    }
    async function perform(button, action) {
        if (busy)
            return;
        busy = true;
        button.disabled = true;
        status.textContent = 'Working…';
        try {
            await action();
        }
        catch (error) {
            status.textContent = error.message;
        }
        finally {
            busy = false;
            button.disabled = false;
        }
    }
    triage.onclick = () => perform(triage, async () => {
        const result = await api(endpoint + '/triage', 'POST', {});
        status.textContent = 'Triage ready for review.';
        show(result.record);
    });
    draft.onclick = () => {
        if (text.value.trim() && !confirm('Replace the current reply text?'))
            return;
        return perform(draft, async () => {
            text.value = (await api(endpoint + '/draft', 'POST', {})).draft;
            status.textContent = 'Draft generated. Review and edit before sending.';
        });
    };
    send.onclick = () => {
        if (!text.value.trim()) {
            status.textContent = 'Enter a reply first.';
            return;
        }
        if (!confirm('Send this reply to ' + contact.email + '?'))
            return;
        return perform(send, async () => {
            const result = await api(endpoint + '/send', 'POST', {
                body: text.value,
                approved: true,
                recipient: contact.email
            });
            show(result.record);
        });
    };
    api(endpoint).then(result => {
        choices = result.choices;
        enabled = result.enabled;
        status.textContent = enabled
            ? (result.record ? 'Review the suggested triage below.' : 'No AI triage is available for this inquiry yet.')
            : 'AI generation is not configured.';
        show(result.record);
    }).catch(error => { status.textContent = error.message; });
}
// Initialize the shared CRM data, filters, table and detail controls.
async function initCrm() {
    let model = await api('/api/contacts');
    const editable = !model.readOnly && model.role !== 'viewer';
    $('#staff-role').textContent = model.role[0].toUpperCase() + model.role.slice(1);
    // Shared inquiries originate on the public site; existing records can be edited here.
    $('#add').hidden = !editable || model.shared;
    $('#export').hidden = model.role !== 'admin';
    $('#logout').onclick = async () => {
        try {
            const { redirectTo } = await api('/api/auth/logout', 'POST');
            location.assign(redirectTo || '/staff-login');
        }
        catch (error) {
            $('#feedback').textContent = error.message;
        }
    };
    const requestedView = new URLSearchParams(location.search).get('view');
    let view = ['open', 'partners', 'overdue'].includes(requestedView) ? requestedView
        : requestedView === 'inquiries' ? 'open' : 'all';
    let selected = model.contacts[0]?.id;
    const fields = { type: 'types', status: 'statuses', pillar: 'pillars', owner: 'owners' };
    const sharedColumns = [
        ['Name', c => c.name], ['Email', c => c.email], ['Inquiry type', c => c.type],
        ['Organization', c => c.details.org], ['Role', c => c.details.role],
        ['Country', c => c.details.country], ['State / province', c => c.details.state],
        ['Phone', c => c.details.phone], ['Areas of interest', c => c.pillar],
        ['Type of support', c => c.support], ['Giving range (USD)', c => c.details.range],
        ['University', c => c.details.university], ['Program', c => c.details.program],
        ['Message', c => c.details.message], ['Newsletter opt-in', c => c.details.news ? 'Yes' : 'No'],
        ['Contact consent', c => c.details.consent ? 'Yes' : 'No'],
        ['Source page', c => c.details.source], ['Submitted', c => new Date(c.inquiries[0].date).toLocaleString()],
        ['Status', c => c.status], ['Owner', c => c.owner],
    ];
    const demoColumns = [['Name / organization', c => c.name], ['Type', c => c.type],
    ['Pillar', c => c.pillar], ['Status', c => c.status], ['Owner', c => c.owner]];
    const columns = model.shared ? sharedColumns : demoColumns;
    $('#columns').innerHTML = columns.map(([label]) => '<th scope="col">' + escapeHtml(label) + '</th>').join('');
    $('#inquiry-table').classList.toggle('wide-inquiries', Boolean(model.shared));
    const feedback = $('#feedback');
    // Rebuild filter choices using the current inquiry data.
    function refreshFilters() {
        for (const [field, key] of Object.entries(fields)) {
            const control = $('#' + field);
            const previous = control.value;
            control.innerHTML = '<option value="">All</option>' + options(model[key].filter(Boolean));
            if (model[key].includes(previous))
                control.value = previous;
        }
    }
    refreshFilters();
    for (const field of Object.keys(fields))
        $('#' + field).addEventListener('change', render);
    $('#search').addEventListener('input', render);
    $('#reset').onclick = () => {
        for (const field of ['search', ...Object.keys(fields)])
            $('#' + field).value = '';
        view = 'all';
        updateViewUrl();
        render();
    };
    document.addEventListener('click', event => {
        const button = event.target.closest('button[data-view]');
        if (!button)
            return;
        view = button.dataset.view;
        updateViewUrl();
        render();
    });
    // Keep the selected CRM view reflected in the browser URL.
    function updateViewUrl() {
        history.replaceState(null, '', view === 'all' ? '/admin' : '/admin?view=' + view);
    }
    // Indicate the active staff navigation item.
    function highlightSidebar() {
        document.querySelectorAll('.staff-nav a[href^="/admin"]').forEach(link => {
            const current = link.getAttribute('href') === (view === 'all' ? '/admin' : '/admin?view=' + view);
            if (current)
                link.setAttribute('aria-current', 'page');
            else
                link.removeAttribute('aria-current');
        });
    }
    const dialog = $('#contact-dialog');
    const contactForm = $('#contact-form');
    contactForm.elements.type.innerHTML = options(model.types);
    contactForm.elements.pillar.innerHTML = options(model.pillars);
    $('#add').onclick = () => {
        contactForm.reset();
        contactForm.querySelector('.error').textContent = '';
        dialog.showModal();
    };
    $('#cancel').onclick = () => dialog.close();
    submit(contactForm, data => api('/api/contacts', 'POST', data), async (result) => {
        model = await api('/api/contacts');
        refreshFilters();
        selected = result.id;
        $('#reset').click();
        dialog.close();
    }, contactForm.querySelector('.error'));
    function render() {
        const all = model.contacts;
        const groups = {
            all,
            open: all.filter(c => c.inquiries.length && !['Closed', 'Partner/Donor'].includes(c.status)),
            partners: all.filter(c => ['Partner',
                'Donor'].includes(c.type) || ['donor',
                    'funder'].includes(c.typeCode) || c.status === 'Partner/Donor'),
            overdue: all.filter(c => c.overdue)
        };
        const labels = {
            all: 'Total contacts',
            open: 'Open inquiries',
            partners: 'Partners / donors',
            overdue: 'Flagged follow-ups'
        };
        $('#stats').innerHTML = Object.entries(labels).map(([key, label]) => '<button data-view="' + key + '" class="' + (key === 'overdue' ? 'flag' : '') + '"><strong>' + groups[key].length + '</strong>' + label + '</button>').join('');
        document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', button.dataset.view === view));
        highlightSidebar();
        const query = $('#search').value.trim().toLowerCase();
        const visible = groups[view].filter(c => ([c.name,
        c.email,
        c.details?.org].some(value => String(value ?? '').toLowerCase().includes(query))) &&
            Object.keys(fields).every(key => !$('#' + key).value || $('#' + key).value === c[key]));
        const contact = visible.find(c => c.id === selected) || visible[0];
        selected = contact?.id;
        // All submitted fields are available in the horizontally scrollable table.
        $('#rows').innerHTML = visible.map(c => {
            const cells = columns.map(([label, getter], index) => {
                const value = getter(c);
                if (index === 0)
                    return `<td><button data-id="${escapeHtml(c.id)}">${escapeHtml(value ||
                        '—')}</button>${c.legacyIdentity ? '<small class="legacy-tag">Legacy identity</small>' : ''}</td>`;
                if (label === 'Status')
                    return `<td><span class="chip">${escapeHtml(value)}</span>${c.overdue ? '<span class="chip warn">Flagged</span>' : ''}</td>`;
                return label === 'Message' ? `<td class="message-cell"><span class="compact-message" title="Open the inquiry to read the complete message">${escapeHtml(value === '' || value == null ? '—' : value)}</span></td>` : `<td>${escapeHtml(value === '' || value == null ? '—' : value)}</td>`;
            });
            return `<tr class="${c.id === selected ? 'selected' : ''}">${cells.join('')}</tr>`;
        }).join('');
        $('#rows').querySelectorAll('button').forEach(button => button.onclick = () => {
            selected = button.dataset.id;
            render();
            $('#detail h2')?.focus();
            $('#detail').scrollIntoView({ block: 'nearest' });
        });
        $('#count').textContent = visible.length + ' of ' + all.length + (model.shared ? ' inquiries' : ' contacts');
        $('#alerts').innerHTML = groups.overdue.length ? groups.overdue.map(c => '<li>' + escapeHtml(c.name) + '</li>').join('') : '<li>No overdue follow-ups.</li>';
        renderDetail(contact);
    }
    // Build the inquiry detail view and its editing controls.
    function renderDetail(contact) {
        const detail = $('#detail');
        if (!contact) {
            detail.textContent = 'No contacts match these filters.';
            return;
        }
        if (model.shared) {
            renderSharedDetail(detail, contact);
            return;
        }
        const entries = (items, key) => items.map(item => '<div class="entry"><small>' + escapeHtml(new Date(item.date).toLocaleString()) + '</small><div>' + escapeHtml(item[key]) + '</div></div>').join('') ||
            '<p>No entries yet.</p>';
        const people = contact.additionalContacts ?? [];
        const peopleList = people.map(person => '<div class="entry"><strong>' + escapeHtml(person.name) + '</strong>' +
            (person.position ? ' · ' + escapeHtml(person.position) : '') + '<div>' + escapeHtml(person.email) + '</div></div>').join('')
            || '<p>No additional contacts yet.</p>';
        detail.innerHTML = '<h2 tabindex="-1">' + escapeHtml(contact.name) + '</h2><p>' + escapeHtml(contact.email) + '</p>' +
            '<form id="assignment"><div class="detail-controls"><label>Owner<select name="owner">' + options(model.owners, contact.owner) + '</select></label><label>Status<select name="status">' + options(model.statuses, contact.status) + '</select></label><button class="primary">Save changes</button></div></form>' +
            '<details open><summary>Inquiries (' + contact.inquiries.length + ')</summary>' + entries(contact.inquiries, 'message') + '</details>' +
            '<details open><summary>Staff notes (' + contact.notes.length + ')</summary>' + entries(contact.notes, 'text') +
            '<form id="note-form"><label>New note<textarea name="note" required maxlength="1500" rows="2"></textarea></label><div><button>Add note</button></div></form></details>';
        detail.insertAdjacentHTML('beforeend', '<details open><summary>Additional contacts (' + people.length + ')</summary>' + peopleList +
            (editable ? '<form id="person-form"><div class="detail-controls"><label>Name<input name="personName" required maxlength="120"></label>' +
                '<label>Email<input name="personEmail" type="email" required maxlength="254"></label>' +
                '<label>Position (optional)<input name="personPosition" maxlength="100"></label><button>Add person</button></div></form>' : '') + '</details>');
        if (!editable) {
            for (const form of detail.querySelectorAll('form')) {
                for (const field of form.elements)
                    field.disabled = true;
            }
            if (model.aiAccess)
                mountInquiryAi(detail, contact);
            return;
        }
        const update = data => api('/api/contacts/' + contact.id, 'PATCH', data);
        const refresh = async () => {
            model = await api('/api/contacts');
            render();
            feedback.textContent = 'Changes saved.';
        };
        submit($('#assignment'), update, refresh, feedback);
        submit($('#note-form'), update, refresh, feedback);
        submit($('#person-form'), update, refresh, feedback);
    }
    // Render the complete inquiry with editable staff fields and immutable
    // consent evidence. Original submitted information remains available separately.
    function renderSharedDetail(detail, contact) {
        const d = contact.details;
        const catalog = model.choices;
        const textField = (label, key, max, required = false, kind = 'text') => `<label>${label}<input name="${key}" type="${kind}" maxlength="${max}" value="${escapeHtml(d[key])}" ${required ? 'required' : ''}></label>`;
        const selectField = (label, key, items, required = false) => {
            const choices = items.map(item => typeof item === 'string' ? { code: item, label: item } : item);
            const unknown = d[key] && !choices.some(item => item.code === d[key]);
            return `<label>${label}<select name="${key}" ${required ? 'required' : ''}>
        <option value="">${required ? 'Choose an option' : '—'}</option>
        ${unknown ? `<option selected value="${escapeHtml(d[key])}">${escapeHtml(d[key])} (legacy)</option>` : ''}
        ${choices.map(item => `<option value="${escapeHtml(item.code)}" ${d[key] === item.code ? 'selected' : ''}>${escapeHtml(item.label)}</option>`).join('')}
      </select></label>`;
        };
        const checks = (label, key, items) => `<fieldset class="inquiry-checks"><legend>${label}</legend>${items.map(item => `<label><input type="checkbox" name="${key}" value="${escapeHtml(item.code)}" ${d[key].includes(item.code) ? 'checked' : ''}>${escapeHtml(item.label)}</label>`).join('')}</fieldset>`;
        const original = contact.original;
        const lookup = (items, code) => items.find(item => item.code === code)?.label || code;
        const originalRows = original ? [
            ['First name', original.first], ['Last name', original.last], ['Email', original.email],
            ['Country', original.country], ['State / province', original.state], ['Phone', original.phone],
            ['Inquiry type',
                lookup(catalog.types, original.type)],
            ['Organization',
                original.org],
            ['Role',
                original.role],
            ['Giving range', original.range], ['University', original.university], ['Program', original.program],
            ['Areas of interest', (original.pillars || []).map(code => lookup(catalog.pillars, code)).join(', ')],
            ['Type of support', (original.support || []).map(code => lookup(catalog.support, code)).join(', ')],
            ['Message', original.message], ['Newsletter opt-in', original.news ? 'Yes' : 'No'],
            ['Contact consent', original.consent ? 'Yes' : 'No'], ['Source page', original.source],
        ] : [];
        const notes = contact.notes.map(note => `<div class="entry"><small>${escapeHtml(new Date(note.date).toLocaleString())}</small><div>${escapeHtml(note.text)}</div></div>`).join('') ||
            '<p>No notes yet.</p>';
        detail.innerHTML = `
      <h2 tabindex="-1">${escapeHtml(contact.name)}</h2>
      <p>${escapeHtml(contact.email)}</p>
      ${contact.legacyIdentity ? '<p class="entry">This older inquiry did not store its own submitted identity. Shared contact details may be inaccurate; verify them before correcting this inquiry.</p>' : ''}
      <form id="assignment">
        <div class="detail-controls">
          <label>Owner<input name="owner" maxlength="120" placeholder="Unassigned" value="${escapeHtml(contact.owner === 'Unassigned' ? '' : contact.owner)}"></label>
          <label>Status<select name="status" required>${options(model.statuses, contact.status)}</select></label>
          ${editable ? '<button class="primary">Save assignment</button>' : ''}
        </div>
      </form>
      <details open>
        <summary>Inquiry details</summary>
        <form id="inquiry-edit" class="inquiry-edit">
          <div class="inquiry-field-grid">
            ${textField('First name', 'first', 100, true)}
            ${textField('Last name', 'last', 100, true)}
            ${textField('Email', 'email', 254, true, 'email')}
            ${textField('Phone (optional)', 'phone', 45, false, 'tel')}
            ${selectField('Country', 'country', catalog.countries, true)}
            ${textField('State / province (optional)', 'state', 120)}
            ${selectField('Inquiry type', 'type', catalog.types, true)}
            ${textField('Organization (if applicable)', 'org', 200)}
            ${textField('Role (if applicable)', 'role', 200)}
            ${selectField('Giving range (USD)', 'range', catalog.ranges)}
            ${textField('University', 'university', 200)}
            ${textField('Program', 'program', 200)}
          </div>
          ${checks('Areas of interest', 'pillars', catalog.pillars)}
          ${checks('Type of support', 'support', catalog.support)}
          <label>Message<textarea name="message" rows="5" maxlength="4000" required>${escapeHtml(d.message)}</textarea></label>
          <dl class="inquiry-recorded">
            <div><dt>Newsletter opt-in</dt><dd>${d.news ? 'Yes' : 'No'}</dd></div>
            <div><dt>Contact consent</dt><dd>${d.consent ? 'Yes' : 'No'}</dd></div>
            <div><dt>Source page</dt><dd>${escapeHtml(d.source || '—')}</dd></div>
            <div><dt>Submitted</dt><dd>${escapeHtml(new Date(contact.inquiries[0].date).toLocaleString())}</dd></div>
          </dl>
          <p class="count">Consent and newsletter choices are recorded as submitted; staff cannot grant consent on someone else's behalf.</p>
          ${editable ? '<button class="primary">Save inquiry details</button>' : ''}
        </form>
      </details>
      ${original ? `<details><summary>Original submission (read-only)</summary><dl class="inquiry-recorded">${originalRows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value ||
            '—')}</dd></div>`).join('')}</dl></details>` : ''}
      <details open><summary>Staff notes (${contact.notes.length})</summary>${notes}
        ${editable ? '<form id="note-form"><label>New note<textarea name="note" required maxlength="1500" rows="2"></textarea></label><div><button>Add note</button></div></form>' : ''}
      </details>
      ${contact.additionalContacts?.length ? `<details><summary>Additional contacts (${contact.additionalContacts.length})</summary>${contact.additionalContacts.map(person => `<div class="entry">${escapeHtml(person.name)}<div>${escapeHtml(person.email)}</div></div>`).join('')}</details>` : ''}
      <p class="error" data-edit-feedback role="status"></p>`;
        const localFeedback = detail.querySelector('[data-edit-feedback]');
        if (!editable) {
            detail.querySelectorAll('form').forEach(form => {
                for (const field of form.elements)
                    field.disabled = true;
            });
        }
        else {
            // Disable unrelated conditional fields while retaining their original snapshot.
            const form = detail.querySelector('#inquiry-edit');
            function conditionalFields() {
                const type = form.elements.type.value;
                for (const [key, visible] of [['range',
                    ['donor',
                        'funder'].includes(type)],
                ['university',
                    type === 'university'],
                ['program',
                    type === 'university']]) {
                    form.elements[key].disabled = !visible;
                    form.elements[key].required = visible;
                }
            }
            form.elements.type.addEventListener('change', conditionalFields);
            conditionalFields();
            const update = (action, payload) => api('/api/contacts/' + encodeURIComponent(contact.id), 'PATCH', {
                action,
                revision: contact.revision,
                ...payload
            });
            const refresh = async () => {
                model = await api('/api/contacts');
                refreshFilters();
                render();
                feedback.textContent = 'Changes saved.';
                const message = detail.querySelector('[data-edit-feedback]');
                if (message)
                    message.textContent = 'Changes saved.';
            };
            submit(detail.querySelector('#assignment'), data => update('assignment', data), refresh, localFeedback);
            submit(detail.querySelector('#note-form'), data => update('note', data), refresh, localFeedback);
            submit(form, data => {
                const emailChanged = data.email.trim().toLowerCase() !== contact.email;
                if (emailChanged &&
                    !confirm('Confirm that this corrected email belongs to the original sender. Future replies will use this address.')) {
                    throw new Error('Email correction cancelled.');
                }
                return update('details', {
                    details: {
                        ...data,
                        range: data.range || '',
                        university: data.university || '',
                        program: data.program || '',
                        pillars: new FormData(form).getAll('pillars'), support: new FormData(form).getAll('support')
                    }, confirmEmail: emailChanged
                });
            }, refresh, localFeedback);
        }
        if (model.aiAccess)
            mountInquiryAi(detail, contact);
    }
    render();
}
