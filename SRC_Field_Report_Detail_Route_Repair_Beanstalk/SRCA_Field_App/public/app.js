// Coordinate the local-first field app, IndexedDB queue, staff access, report forms, and
// synchronization.
// Field reporter: local-first forms, offline storage, authentication, and synchronization.
const main = document.querySelector('#main'), nav = document.querySelector('#nav');
let user, projects = [], page = 'home', busy = false, gps = null, photos = [];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
}[c]));
// Keep the existing IndexedDB name and schema to preserve records across updates.
const dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open('src-field-v02', 1);
    r.onupgradeneeded = () => {
        r.result.createObjectStore('meta');
        r.result.createObjectStore('records', { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
});
// Resolve IndexedDB operations only after their transaction completes; rejected transactions surface to
// the caller.
async function store(name, method, ...args) {
    const db = await dbp;
    return new Promise((resolve, reject) => {
        const tx = db.transaction(name, ['put',
            'delete'].includes(method) ? 'readwrite' : 'readonly'), r = tx.objectStore(name)[method](...args);
        tx.oncomplete = () => resolve(r.result);
        tx.onabort = tx.onerror = () => reject(tx.error);
    });
}
const meta = (k) => store('meta', 'get', k), set = (k, v) => store('meta', 'put', v, k), all = () => store('records', 'getAll');
// Send API requests with the current field token and distinguish authentication and conflict errors.
async function api(path, body) {
    const r = await fetch('./api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + (user?.token || '')
        },
        body: body ? JSON.stringify(body) : undefined
    });
    if (!r.ok) {
        const e = new Error(r.status === 401 ? 'Sign in online to renew access' : `Server response ${r.status}`);
        e.status = r.status;
        const detail = await r.json().catch(() => null);
        if (detail?.error)
            e.message = detail.error;
        if (r.status === 409)
            e.conflict = detail;
        throw e;
    }
    return r.json();
}
const reviewStatuses = new Map();
// Refresh review labels for the signed-in worker without applying responses after an account switch.
async function refreshReviewStatuses() {
    const staffRef = user.staffRef;
    const sent = (await all()).filter(record => record.owner === user.email && record.status === 'sent');
    for (let offset = 0; offset < sent.length; offset += 100) {
        const ids = sent.slice(offset, offset + 100).map(record => record.id);
        const statuses = await api('record-status', { ids });
        if (user?.staffRef !== staffRef)
            return;
        for (const { id, status } of statuses)
            reviewStatuses.set(id, status);
    }
}
// Derive a display label for the saved report without changing its stored data.
function recordLabel(record) {
    if (record.status !== 'sent')
        return record.status;
    const review = reviewStatuses.get(record.id);
    if (review === 'approved')
        return 'Approved';
    if (review === 'rejected')
        return 'Rejected';
    return 'Sent for review';
}
// Refresh the visible connection indicator for the field worker.
function connection() {
    const el = document.querySelector('#connection');
    el.className = navigator.onLine ? '' : 'offline';
    el.textContent = navigator.onLine ? 'Online • records save on this phone first' : 'Offline • records save on this phone';
}
// Initialize the current staff identity and its local session metadata after sign-in.
async function acceptSignIn(next) {
    const pending = (await all()).filter(r => r.status !== 'sent');
    if (pending.some(r => r.owner !== next.email && (!r.staffRef || r.staffRef !== next.staffRef)))
        throw Error('Pending records belong to another worker. Use Recover pending records to back them up before switching accounts.');
    for (const r of pending) {
        if (r.staffRef === next.staffRef && r.owner !== next.email) {
            r.owner = next.email;
            await store('records', 'put', r);
        }
    }
    user = next;
    await set('user', user);
    await set('renewRequired', false);
    try {
        projects = await api('projects');
        await set('projects', projects);
    }
    catch (e) {
        projects = await meta('projects') || [];
    }
    await show('home');
    sync();
}
// Render and handle the sign-in flow for the available deployment mode.
async function login() {
    page = 'login';
    nav.hidden = true;
    main.innerHTML = '<img class="brand" src="./full.svg" alt="Solomon Rise & Care Association"><h1>Staff sign in</h1><form id="login"><p id="message" role="alert">Checking sign-in availability…</p></form><button id="recover" class="wide secondary">Recover pending records</button>';
    document.querySelector('#recover').onclick = recovery;
    const form = document.querySelector('#login');
    const mode = navigator.onLine ? await api('sign-in-mode').catch(() => null) : null;
    if (!form.isConnected)
        return;
    if (!mode) {
        form.querySelector('#message').textContent = 'Connect to the server to sign in.';
        return;
    }
    if (mode.cognito) {
        form.innerHTML = '<button class="wide">Sign in with Cognito</button><p id="message" role="alert"></p>';
        form.onsubmit = event => {
            event.preventDefault();
            location.assign('/auth/login?app=field');
        };
        return;
    }
    form.innerHTML = "<label for=\"email\">Email</label><input id=\"email\" type=\"email\" required autocomplete=\"username\"><label for=\"password\">Password</label><input id=\"password\" type=\"password\" required autocomplete=\"current-password\"><button class=\"wide\">Sign in</button><p id=\"message\" role=\"alert\"></p>";
    document.querySelector("#email").value = user?.email || "";
    document.querySelector('#login').onsubmit = async (e) => {
        e.preventDefault();
        try {
            const next = await api('login', {
                email: document.querySelector('#email').value,
                password: document.querySelector('#password').value
            });
            await acceptSignIn(next);
        }
        catch (e) {
            document.querySelector('#message').textContent = e.message;
        }
    };
}
// Sign out of the device even when server-side field-session revocation fails.
// Keep locally saved reports for recovery; never delete the IndexedDB records store.
async function signOut() {
    const message = document.querySelector('#msg');
    if (busy) {
        message.textContent = 'Wait for sync to finish before signing out.';
        return;
    }
    const pending = (await all()).filter(record => record.status !== 'sent');
    if (pending.length && !confirm(`You have ${pending.length} report(s) still saved on this device. They will remain here for recovery after sign-out. Sign out anyway?`))
        return;
    const token = user?.token;
    let redirectTo = null;
    let serverLogoutFailed = false;
    if (navigator.onLine) {
        // Revoke the central Cognito browser session first. A field database
        // permission failure must not prevent clearing the local sign-in.
        try {
            const mode = await api('sign-in-mode');
            if (mode.cognito) {
                const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
                if (!response.ok) throw Error('Cognito logout failed');
                ({ redirectTo } = await response.json());
            }
        } catch (error) {
            serverLogoutFailed = true;
            console.warn('Central sign-out could not be confirmed:', error);
        }
        // Best effort: revoke the field token. A missing DELETE grant on
        // field_app_sessions must not trap the worker on the settings screen.
        try {
            const response = await fetch('./api/sign-out', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') },
                body: '{}'
            });
            if (!response.ok) throw Error(`Field session revocation failed (${response.status})`);
        } catch (error) {
            serverLogoutFailed = true;
            console.warn('Field session revocation could not be confirmed:', error);
        }
    } else {
        serverLogoutFailed = true;
    }
    try {
        await set('user', null);
        await set('projects', []);
        await set('renewRequired', true);
    } catch (error) {
        message.textContent = 'Could not clear saved sign-in information on this device. Please retry.';
        return;
    }
    user = null;
    projects = [];
    reviewStatuses.clear();
    if (redirectTo) {
        location.assign(redirectTo);
        return;
    }
    await login();
    if (serverLogoutFailed) {
        const loginMessage = document.querySelector('#message');
        if (loginMessage) loginMessage.textContent = 'Signed out on this device. Server sign-out could not be confirmed; reconnect and sign out again to revoke the remote session.';
    }
}
// Switch the app workspace and update its visible navigation state.
async function show(p) {
    if (!user || user.offlineUntil < Date.now())
        return login();
    page = p;
    nav.hidden = false;
    nav.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.page === p));
    const rows = (await all()).filter(r => r.owner === user.email), pending = rows.filter(r => r.status !== 'sent');
    const warning = (await meta('renewRequired') ||
        user.offlineUntil - Date.now() < 30 * 86400000) ? '<article>Offline access expires soon. Renew your sign in while online.</article>' : '';
    if (p === 'home') {
        main.innerHTML = warning + `<h1>New report</h1><p>What would you like to record?</p>
    <span class="tag">${pending.length} / 10 waiting to sync</span>
    <div class="entry-choices">
      <button class="project entry-choice" data-kind="Project">Enter project report</button>
      <button class="project entry-choice" data-kind="Business">Enter business report</button>
    </div>
    <h2>Projects</h2>
    <div class="work-list">${projects.filter(item => item.type === 'Project').map(item => `<button class="project" data-work="${esc(item.id)}" data-kind="Project">${esc(item.name)} →</button>`).join('') ||
            '<p>No projects available. Connect to refresh the list.</p>'}</div>
    <h2>Businesses</h2>
    <div class="work-list">${projects.filter(item => item.type === 'Business').map(item => `<button class="project" data-work="${esc(item.id)}" data-kind="Business">${esc(item.name)} →</button>`).join('') ||
            '<p>No businesses available. Connect to refresh the list.</p>'}</div>`;
        main.querySelectorAll('[data-kind]').forEach(button => {
            button.disabled = pending.length >= 10;
            button.onclick = () => record(button.dataset.kind, button.dataset.work);
        });
    }
    else if (p === 'records' || p === 'sync') {
        main.innerHTML = warning + `<h1>${p === 'sync' ? 'Sync center' : 'My reports'}</h1>
            <p>${pending.length} of 10 queue spaces used.</p>
            <div class="report-status-summary" id="report-status-summary" aria-label="Report status counts"></div>
            <fieldset class="report-status-filter" id="report-status-filter"><legend>Show reports</legend>
              <label><input type="radio" name="report-filter" value="all" checked> All</label>
              <label><input type="radio" name="report-filter" value="waiting"> Waiting to upload</label>
              <label><input type="radio" name="report-filter" value="pending"> Pending approval</label>
              <label><input type="radio" name="report-filter" value="approved"> Approved</label>
              <label><input type="radio" name="report-filter" value="other"> Needs attention</label>
            </fieldset>
            <button id="sync" class="wide gold">Sync now</button>
            <p id="syncmsg" role="status"></p><div id="record-list"></div>`;
        document.querySelector('#sync').onclick = () => sync(true);
        const host = document.querySelector('#record-list');
        const summary = document.querySelector('#report-status-summary');
        const filters = document.querySelector('#report-status-filter');
        const { node, button } = ReportEditor;
        let displayRows = rows.slice().reverse().map(local => ({ local, remote: null }));
        function category(local, remote) {
            if (local && local.status !== 'sent') {
                return local.status === 'waiting to sync' ? 'waiting' : 'other';
            }
            const status = String(remote?.review_status || reviewStatuses.get(local?.id) || '').toLowerCase();
            if (status === 'approved') return 'approved';
            if (status === 'rejected' || status === 'changes_requested') return 'other';
            return 'pending';
        }
        function card(local, remote) {
            const article = node('article', null, host);
            article.className = 'report-record-card';
            node('strong', remote?.project || local?.payload.projectName || 'Report', article);
            node('p', [remote?.visit_date || local?.payload.date,
                remote?.category || local?.payload.category].filter(Boolean).join(' · '), article);
            node('span', local && local.status !== 'sent' ? local.status :
                remote?.review_status || (local ? recordLabel(local) : 'Sent for review'), article).className = 'tag';
            button(article, 'View report', () => openRecord(local, remote).catch(e => alert(e.message)));
            if (local?.status === 'conflict' && !remote)
                button(article, 'Compare versions', () => compare(local));
        }
        function render() {
            if (!host.isConnected) return;
            const counts = { waiting: 0, pending: 0, approved: 0, other: 0 };
            for (const { local, remote } of displayRows) counts[category(local, remote)]++;
            summary.replaceChildren();
            for (const [key, label] of [['waiting','Waiting to upload'],['pending','Pending approval'],['approved','Approved'],['other','Needs attention']]) {
                const box = document.createElement('div');
                box.className = 'report-status-count';
                const number = document.createElement('strong'); number.textContent = String(counts[key]);
                const name = document.createElement('span'); name.textContent = label;
                box.append(number, name); summary.append(box);
            }
            const selected = filters.querySelector('input[name="report-filter"]:checked')?.value || 'all';
            host.replaceChildren();
            const visible = displayRows.filter(({local,remote}) => selected === 'all' || category(local,remote) === selected);
            for (const {local,remote} of visible) card(local,remote);
            if (!visible.length) node('p', 'No reports in this category.', host);
        }
        filters.addEventListener('change', render);
        render();
        // Local records remain visible offline; server results supply current review decisions.
        if (navigator.onLine && (p === 'records' || p === 'sync')) {
            const actor = user.staffRef;
            try {
                const remote = await api('my-reports');
                if (!host.isConnected || user?.staffRef !== actor) return;
                const known = new Map(rows.map(row => [row.id, row]));
                const ids = new Set(remote.map(row => row.id));
                for (const row of remote) {
                    const local = known.get(row.id);
                    if (local?.status === 'conflict' && row.sync_status === 'synced' && !busy) {
                        local.status = 'sent';
                        delete local.conflict;
                        delete local.editPending;
                        local.payload.photos = [];
                        await store('records', 'put', local);
                    }
                }
                displayRows = remote.map(row => ({local:known.get(row.id), remote:row}));
                displayRows.push(...rows.filter(row => !ids.has(row.id)).reverse().map(local => ({local,remote:null})));
                render();
            } catch (error) {
                if (host.isConnected) document.querySelector('#syncmsg').textContent =
                    'Showing saved local reports. Approval counts may be outdated until online: ' + error.message;
            }
        } else if (!navigator.onLine) {
            document.querySelector('#syncmsg').textContent = 'Offline: approval counts reflect the last status received on this device.';
        }
    }
    else {
        main.innerHTML = warning + `<div class="settings">
  <h1>Settings</h1>
  <dl class="settings-account">
    <div><dt>Signed in as</dt><dd>${esc(user.email)}</dd></div>
    <div><dt>Offline access expires</dt><dd><time datetime="${new Date(user.offlineUntil).toISOString()}">${new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(user.offlineUntil)}</time></dd></div>
  </dl>
  <button id="renew" class="wide">Renew sign-in</button>
  <section class="settings-device" aria-labelledby="device-settings">
    <h2 id="device-settings">On this device</h2>
    <button id="recover" class="wide secondary">Recover pending records</button>
    <button id="signout" class="wide secondary">Sign out</button>
    <button id="persist" class="wide secondary">Request durable storage</button>
    <button type="button" class="wide secondary" data-privacy>Privacy &amp; photo consent policy</button>
    <p id="msg" role="status"></p>
  </section>
</div>`;
        document.querySelector('#renew').onclick = login;
        document.querySelector('#signout').onclick = signOut;
        document.querySelector('#recover').onclick = recovery;
        document.querySelector('#persist').onclick = async () => document.querySelector('#msg').textContent = await navigator.storage?.persist?.() ? 'Durable storage granted' : 'Storage protection not granted';
    }
}
// Render a report for the selected work item; all new records save locally first.
// Open local drafts without a connection; fetch authoritative history only
// through the authenticated, owner-scoped API. Never cache private photo responses.
async function openRecord(local, remote) {
    if (busy)
        throw Error('Synchronization is running. Open the report after it finishes.');
    const actor = user.staffRef, id = remote?.id || local.id;
    const { node, button, view, edit, display } = ReportEditor;
    page = 'report-detail';
    main.replaceChildren();
    const back = button(main, 'Back to my records', () => show('records'));
    const pending = local?.status === 'waiting to sync';
    let server;
    let readError = null;
    if (navigator.onLine && !pending) {
        try {
            server = await api('report-detail?id=' + encodeURIComponent(id));
        }
        catch (error) {
            readError = error;
        }
    }
    if (page !== 'report-detail' || user?.staffRef !== actor || !back.isConnected)
        return;
    const payload = pending ? local.payload : server?.payload || server?.legacy || local?.payload;
    const heading = node('h1', server?.project || remote?.project || payload?.projectName || 'Report details', main);
    heading.className = 'report-page-heading';
    const status = node('p', pending ? 'Waiting to upload' : server?.status || remote?.review_status || 'Saved local copy', main);
    status.className = 'report-page-status';
    if (readError) {
        const warning = node('p', 'Full report details could not be loaded: ' + readError.message, main);
        warning.className = 'report-read-warning';
        warning.setAttribute('role', 'alert');
    }
    if (!payload && remote) {
        const overview = node('section', null, main);
        overview.className = 'report-detail report-section';
        node('h3', 'Available report summary', overview);
        const summary = {};
        for (const [key, value] of Object.entries({
            project: remote.project, date: remote.visit_date, category: remote.category,
            status: remote.review_status, people: remote.people_served, note: remote.note
        })) if (value !== null && value !== undefined && value !== '') summary[key] = value;
        ReportEditor.display(overview, summary);
        node('p', 'This is a summary only. Full details and photos require the server report to load successfully.', overview);
    }
    const photoSource = version => async (index) => {
        const response = await fetch('./api/report-photo?id=' + encodeURIComponent(id) + '&version=' + version + '&index=' + index, {
            headers: { Authorization: 'Bearer ' + user.token },
            cache: 'no-store'
        });
        if (!response.ok)
            throw Error('Photo unavailable (' + response.status + ')');
        const blob = await response.blob();
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(Error('Photo could not be opened.'));
            reader.readAsDataURL(blob);
        });
    };
    if (payload) view(main, payload, server && !pending ? photoSource(server.currentVersion) : null);
    if (pending && !local.editPending && payload.reportVersion === 4) {
        button(main, 'Edit draft photos and consent', () => {
            const kind = projects.find(item => item.id === payload.project)?.type;
            if (!kind) {
                alert('This project or business is not in the saved list. Connect to refresh it before editing photos.');
                return;
            }
            record(kind, payload.project, local);
        });
    }
    if (pending &&
        !local.editPending ||
        server?.payload &&
        !pending &&
        local?.status !== 'conflict' &&
        server.syncStatus === 'synced') {
        button(main, 'Edit report', () => {
            page = 'report-edit';
            main.replaceChildren();
            edit(main, payload, async (changes) => {
                if (user?.staffRef !== actor)
                    throw Error('Sign in again.');
                if (busy)
                    throw Error('Synchronization is running. Try again.');
                if (pending) {
                    const latest = await store('records', 'get', id);
                    if (latest?.status !== 'waiting to sync' || latest.editPending)
                        throw Error('Report changed. Reopen it.');
                    if (changes.gps &&
                        (changes.gps.latitude !== latest.payload.gps.latitude ||
                            changes.gps.longitude !== latest.payload.gps.longitude))
                        changes.gps = {
                            latitude: changes.gps.latitude,
                            longitude: changes.gps.longitude,
                            corrected: true
                        };
                    latest.payload = { ...latest.payload, ...changes };
                    await store('records', 'put', latest);
                }
                else {
                    // Queue an immutable correction request with its base version.
                    // Retrying the same edit ID cannot create duplicate revisions.
                    const rows = await all();
                    if (rows.filter(r => r.status !== 'sent').length >= 10)
                        throw Error('Queue full. Sync before editing.');
                    const latest = rows.find(r => r.id === id);
                    if (latest && latest.status !== 'sent')
                        throw Error('A correction is already queued.');
                    await store('records', 'put', {
                        id, owner: user.email, staffRef: actor,
                        payload: { ...payload, ...changes, photos: [] }, status: 'waiting to sync',
                        editPending: {
                            id,
                            baseVersion: server.currentVersion,
                            editId: crypto.randomUUID(),
                            changes
                        }
                    });
                }
                await show('records');
                sync();
            }, () => openRecord(local, remote).catch(e => alert(e.message)));
        });
    }
    else if (!pending && !server && !readError)
        node('p', 'Connect to the internet to open the latest submitted version and edit it.', main);
    if (server && !pending) {
        node('h2', 'Version history', main);
        for (const version of server.history) {
            const section = node('details', null, main);
            node('summary', `Version ${version.version} · ${version.submittedAt}`, section);
            view(section, version.payload, photoSource(version.version));
        }
        node('h2', 'Review history', main);
        display(main, server.reviews);
        if (server.conflicts.some(c => !c.resolved_at))
            node('p', 'Conflicting versions are preserved. An administrator must choose the version to review.', main);
    }
}
// Build the report form for the selected work item, optionally restoring an existing local draft.
function record(kind, selectedId, existing = null) {
    const choices = projects.filter(item => item.type === kind);
    const label = kind === 'Business' ? 'business' : 'project';
    let project = null;
    const picker = `<label>Choose a ${label}<select name="workItem" required>
       <option value="">Select a ${label}</option>
       ${choices.map(item => `<option value="${esc(item.id)}" ${item.id === selectedId ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}
     </select></label>`;
    if (!choices.length) {
        main.innerHTML = `<h1>Enter ${label} report</h1><p>No matching entries are available in your saved list.</p>
     <button id="work-back" class="secondary">Back</button>`;
        main.querySelector('#work-back').onclick = () => show('home');
        return;
    }
    page = existing ? 'report-edit' : 'record';
    gps = existing ? structuredClone(existing.payload.gps) : null;
    photos = existing ? structuredClone(existing.payload.photos) : [];
    const reportTypes = kind === 'Business' ? ['Business report', 'Business Activity'] :
        ['Project visit', 'Business report'];
    main.innerHTML = `
        <button id="back" class="secondary">← Projects</button>
        <h1>${existing ? 'Edit saved' : 'Enter'} ${label} report</h1>
        <form id="entry">
            ${picker}
            <label>Date of the visit
                <input name="date" type="date" required value="${new Date().toLocaleDateString('en-CA')}">
            </label>
            <label>Type of report
                <select name="type">${reportTypes.map(type => `<option>${type}</option>`).join('')}</select>
            </label>
            ${kind !== 'Business' ? `
                <label>Number of SR&amp;C staff / field workers present
                    <input name="fieldWorkers" type="number" min="0" max="2147483647"
                        step="1" required placeholder="Enter number">
                </label>` : ''}
            <div id="reportFields"></div>
            <fieldset id="metrics">
                <legend>Business metrics</legend>
                <label>Number of people served
                    <input name="people" type="number" min="0" step="1" value="0" required>
                </label>
                <div class="grid">
                    <label>Number of employees
                        <input name="employees" type="number" min="0" step="1" value="0" required>
                    </label>
                    <label>Total hours worked
                        <input name="hours" type="number" min="0" step="0.01" value="0" required>
                    </label>
                </div>
                <label>Total monthly revenue (SBD)
                    <input name="revenue" type="number" min="0" step="0.01" value="0" required>
                </label>
                <label>Month these business figures cover
                    <input name="month" type="month" required>
                </label>
            </fieldset>
            <fieldset>
                <legend>Location (required)</legend>
                <p>Are you on site now?</p>
                <button type="button" id="loc">Yes — capture GPS</button>
                <button type="button" class="secondary" id="later">Not yet</button>
                <p id="gps" role="status">Capture your location before leaving the site.</p>
            </fieldset>
            <fieldset>
                <legend>Photos and consent (optional)</legend>
                <p class="muted">Up to 5 photos. Record consent for every person shown,
                    or indicate that nobody is in the photo.</p>
                <label>Take a photo
                    <input id="camera" type="file" accept="image/*" capture="environment">
                </label>
                <label>Choose a photo
                    <input id="files" type="file" accept="image/*">
                </label>
                <p id="photo-status" role="status"></p>
                <div id="photos"></div>
            </fieldset>
            <label>Brief notes about this visit
                <textarea name="note" maxlength="500" rows="3"
                    placeholder="Short summary (500 characters max)"></textarea>
            </label>
            <button id="save" class="wide gold">Save record on this phone</button>
            <p id="err" role="alert" class="error"></p>
        </form>`;
    const form = document.querySelector('#entry');
    if (existing) {
        // Unsent v4 reports can still change the actual photo evidence; once
        // submitted it is immutable and remains in the private version history.
        for (const key of ['date',
            'type',
            'fieldWorkers',
            'people',
            'employees',
            'hours',
            'revenue',
            'month',
            'note']) {
            if (form.elements[key] && existing.payload[key] != null)
                form.elements[key].value = existing.payload[key];
        }
        form.querySelector('#gps').textContent = 'Saved report location retained. Capture a new location only if appropriate.';
        renderPhotos();
    }
    const details = setupReportFields(existing?.payload);
    let preparingPhotos = 0;
    document.querySelector('#back').onclick = () => {
        if (confirm('Discard unsaved changes?'))
            show(existing ? 'records' : 'home');
    };
    // Capture GPS only while this form is active, not after the user navigates away.
    document.querySelector('#loc').onclick = () => {
        const status = form.querySelector('#gps');
        status.textContent = 'Getting location…';
        navigator.geolocation.getCurrentPosition(position => {
            if (!form.isConnected)
                return;
            gps = {
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracy: position.coords.accuracy,
                capturedAt: new Date().toISOString()
            };
            status.textContent = `Location captured (${Math.round(gps.accuracy)} m accuracy)`;
        }, error => {
            if (form.isConnected)
                status.textContent = error.message;
        }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 });
    };
    document.querySelector('#later').onclick = () => {
        form.querySelector('#gps').textContent = 'Capture GPS when you arrive, before saving.';
    };
    // Reserve space for photos being compressed so parallel selections cannot exceed five.
    for (const id of ['camera', 'files']) {
        form.querySelector('#' + id).onchange = async (event) => {
            const input = event.target;
            const file = input.files[0];
            if (!file)
                return;
            input.value = '';
            if (photos.length + preparingPhotos >= 5)
                return alert('Maximum 5 photos');
            preparingPhotos++;
            const status = form.querySelector('#photo-status');
            status.textContent = 'Preparing photo…';
            form.querySelector('#save').disabled = true;
            try {
                const data = await compress(file);
                if (!form.isConnected)
                    return;
                if (photos.length >= 5)
                    throw Error('Maximum 5 photos');
                photos.push(PhotoConsent.newPhoto(data));
                renderPhotos();
            }
            catch (error) {
                if (form.isConnected)
                    alert(error.message);
            }
            finally {
                preparingPhotos--;
                if (form.isConnected && preparingPhotos === 0) {
                    status.textContent = '';
                    form.querySelector('#save').disabled = false;
                }
            }
        };
    }
    document.querySelector('#entry').onsubmit = async (e) => {
        e.preventDefault();
        const err = document.querySelector('#err'), btn = document.querySelector('#save');
        btn.disabled = true;
        try {
            if (preparingPhotos > 0)
                throw Error('Finish preparing photos before saving.');
            if (!gps)
                throw Error('Capture GPS before saving.');
            const submittedPhotos = photos.map(PhotoConsent.forSubmission);
            if (submittedPhotos.some(p => !PhotoConsent.validate(p, ReportFields.currentVersion)))
                throw Error('Complete consent for each person in every photo, or confirm that no people are shown.');
            if (existing) {
                const latest = await store('records', 'get', existing.id);
                if (busy || latest?.status !== 'waiting to sync' || latest.editPending)
                    throw Error('Report changed. Reopen it before editing.');
            }
            else if ((await all()).filter(r => r.status !== 'sent').length >= 10) {
                throw Error('Queue full. Sync before adding another record.');
            }
            const { workItem, ...f } = Object.fromEntries(new FormData(e.target));
            project = choices.find(item => item.id === workItem);
            if (!project)
                throw Error('Choose a ' + label + ' before saving.');
            const id = existing?.id || crypto.randomUUID();
            const payload = {
                ...f, id, savedAt: existing?.payload.savedAt || new Date().toISOString(),
                project: project.id, projectName: project.name, pillar: project.pillar,
                gps, photos: submittedPhotos
            };
            for (const k of ['people', 'employees', 'hours', 'revenue'])
                payload[k] = Number(f[k] || 0);
            if (f.type === 'Project visit') {
                Object.assign(payload, details());
                if (!ReportFields.validate(payload.category, payload.details))
                    throw Error('Complete the project report fields.');
                payload.people = payload.details.people ?? 0;
            }
            if (kind !== 'Business') {
                payload.fieldWorkers = Number(f.fieldWorkers);
                if (!Number.isSafeInteger(payload.fieldWorkers) ||
                    payload.fieldWorkers < 0 ||
                    payload.fieldWorkers > 2147483647)
                    throw Error('Enter a valid field worker count.');
            }
            payload.reportVersion = ReportFields.currentVersion;
            await store('records', 'put', {
                id,
                owner: user.email,
                staffRef: user.staffRef,
                payload,
                status: 'waiting to sync'
            });
            await show('records');
            sync();
        }
        catch (e) {
            err.textContent = e.message;
            btn.disabled = false;
        }
    };
}
// Compress photos locally, preserving the existing JPEG and payload size limits.
async function compress(file) {
    const image = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    let quality = 0.8;
    let data = canvas.toDataURL('image/jpeg', quality);
    while (data.length > 500000 && quality > 0.2) {
        quality -= 0.1;
        data = canvas.toDataURL('image/jpeg', quality);
    }
    if (data.length > 600000)
        throw Error('Photo too large after compression');
    return data;
}
// Show the consent policy in a modal so the worker does not lose an unsaved report.
// The policy is bundled inside index.html, so opening it makes no network request.
const privacyDialog = document.querySelector('#privacy-policy');
let privacyTrigger;
document.addEventListener('click', event => {
    const trigger = event.target.closest('[data-privacy]');
    if (!trigger || privacyDialog.open)
        return;
    privacyTrigger = trigger;
    privacyDialog.showModal();
});
privacyDialog.addEventListener('close', () => privacyTrigger?.focus());
// Any change to a consenting person or guardian invalidates the previous confirmation.
function resetPhotoConfirmation(photo, article) {
    photo.confirmed = false;
    photo.consentAt = null;
    const checkbox = article?.querySelector('[data-confirm]');
    if (checkbox)
        checkbox.checked = false;
}
// Record the worker confirmation for the currently entered consent evidence.
function confirmPhoto(photo, confirmed) {
    photo.confirmed = confirmed;
    photo.consentAt = confirmed ? new Date().toISOString() : null;
}
// Each photo can contain any combination of consenting adults and minors.
// A no-people declaration is distinct from personal consent and stores no names.
function renderPhotos() {
    const el = document.querySelector('#photos');
    el.innerHTML = photos.map((photo, index) => {
        const exempt = photo.consentMode === 'no-people';
        const entries = photo.consentEntries.map((entry, row) => `
            <fieldset class="consent-person">
                <legend>Person ${row + 1}</legend>
                <label>Who is giving consent?
                    <select data-role="${row}">
                        <option value="self" ${entry.role === 'self' ? 'selected' : ''}>
                            Adult consenting for themselves
                        </option>
                        <option value="guardian" ${entry.role === 'guardian' ? 'selected' : ''}>
                            Parent or legal guardian consenting for a minor
                        </option>
                    </select>
                </label>
                <label>${entry.role === 'guardian' ? 'Minor’s name or identifying label' : 'Adult’s name'}
                    <input data-person="${row}" maxlength="200" value="${esc(entry.person)}" required>
                </label>
                ${entry.role === 'guardian' ? `
                    <label>Name of parent or legal guardian giving consent
                        <input data-guardian="${row}" maxlength="200"
                            value="${esc(entry.guardian)}" required>
                    </label>` : ''}
                <button type="button" class="secondary" data-remove-person="${row}">
                    Remove person
                </button>
            </fieldset>`).join('');
        return `
            <article class="photo" data-photo="${index}">
                <h3>Photo ${index + 1}</h3>
                <img src="${esc(photo.data)}" alt="Visit photo ${index + 1}">
                <button type="button" class="secondary wide" data-privacy
                    aria-label="Read privacy and photo consent policy for photo ${index + 1}">
                    Read privacy &amp; photo consent policy
                </button>
                <p class="muted">Show this policy to anyone photographed before recording consent.
                    Draft wording must be approved by SR&amp;C before use with real people.</p>
                <label class="consent-check">
                    <input type="checkbox" data-no-people ${exempt ? 'checked' : ''}>
                    No people are visible in this photo; personal consent is not required.
                </label>
                ${exempt ? `
                    <p class="muted">This declaration is saved with the photo. It remains private
                        and subject to the association’s review and publication rules.</p>` : `
                    <p class="muted">List each person shown. For minors, record the name of
                        the parent or legal guardian who gave consent. Explain the policy first.</p>
                    ${entries}
                    <button type="button" class="secondary wide" data-add-person
                        ${photo.consentEntries.length >= PhotoConsent.maxEntries ? 'disabled' : ''}>
                        Add another person
                    </button>
                    <label class="consent-check">
                        <input type="checkbox" data-confirm ${photo.confirmed ? 'checked' : ''}>
                        I confirm that every named adult or authorized guardian voluntarily
                        agreed to this photo being stored and used as explained in the draft
                        policy. Any public use requires separate SR&amp;C review.
                    </label>`}
                <button type="button" class="secondary wide" data-remove-photo>Remove photo</button>
            </article>`;
    }).join('');
    el.querySelectorAll('[data-photo]').forEach(article => {
        const index = Number(article.dataset.photo);
        const photo = photos[index];
        article.querySelector('[data-no-people]').onchange = event => {
            photo.consentMode = event.target.checked ? 'no-people' : 'people';
            confirmPhoto(photo, event.target.checked);
            renderPhotos();
            el.querySelector(`[data-photo="${index}"] [data-no-people]`)?.focus();
        };
        article.querySelector('[data-remove-photo]').onclick = () => {
            photos.splice(index, 1);
            renderPhotos();
        };
        if (photo.consentMode === 'no-people')
            return;
        article.querySelector('[data-confirm]').onchange = event => confirmPhoto(photo, event.target.checked);
        article.querySelector('[data-add-person]').onclick = () => {
            if (photo.consentEntries.length >= PhotoConsent.maxEntries)
                return;
            photo.consentEntries.push({ person: '', role: 'self', guardian: '' });
            resetPhotoConfirmation(photo);
            renderPhotos();
            el.querySelector(`[data-photo="${index}"] [data-person="${photo.consentEntries.length - 1}"]`)?.focus();
        };
        article.querySelectorAll('[data-person], [data-guardian]').forEach(input => {
            input.oninput = () => {
                const key = input.hasAttribute('data-person') ? 'person' : 'guardian';
                photo.consentEntries[Number(input.dataset[key])][key] = input.value;
                resetPhotoConfirmation(photo, article);
            };
        });
        article.querySelectorAll('[data-role]').forEach(select => {
            select.onchange = () => {
                const row = Number(select.dataset.role);
                photo.consentEntries[row].role = select.value;
                photo.consentEntries[row].guardian = '';
                resetPhotoConfirmation(photo);
                renderPhotos();
                el.querySelector(`[data-photo="${index}"] [data-role="${row}"]`)?.focus();
            };
        });
        article.querySelectorAll('[data-remove-person]').forEach(button => {
            button.onclick = () => {
                photo.consentEntries.splice(Number(button.dataset.removePerson), 1);
                resetPhotoConfirmation(photo);
                renderPhotos();
            };
        });
    });
}
// Send each saved payload unchanged. A retry uses the same UUID and data, so
// the server can detect duplicates. Only clear local image bytes after acknowledgement.
async function sync(manual = false) {
    if (busy || !user || !navigator.onLine || page === 'login' || page === 'recovery' || ['report-edit',
        'report-detail'].includes(page) ||
        user.offlineUntil < Date.now())
        return;
    busy = true;
    let msg = 'All queued records sent.';
    try {
        for (const r of (await all()).filter(r => r.owner === user.email && r.status === 'waiting to sync')) {
            try {
                await api(r.editPending ? 'report-edit' : 'records', r.editPending || r.payload);
                delete r.editPending;
                r.status = 'sent';
                r.payload.photos = [];
                await store('records', 'put', r);
            }
            catch (e) {
                if (e.status === 409 && (!r.editPending || e.conflict?.conflict === true)) {
                    r.status = 'conflict';
                    r.conflict = e.conflict;
                    await store('records', 'put', r);
                    msg = 'A conflict needs review.';
                    continue;
                }
                throw e;
            }
        }
        await refreshReviewStatuses();
    }
    catch (e) {
        msg = e.message;
        if (e.status === 401)
            await set('renewRequired', true);
    }
    finally {
        busy = false;
        if (['records', 'sync'].includes(page) && !nav.hidden) {
            await show(page);
            document.querySelector('#syncmsg').textContent = msg;
        }
    }
}
function compare(r) {
    if (r.editPending) {
        openRecord(r, null).catch(e => alert(e.message));
        return;
    }
    main.innerHTML = `<h1>Compare versions</h1><p>Both versions are preserved for admin review. Do not create a duplicate record.</p><h2>Server version</h2><pre style="white-space:pre-wrap">${esc(JSON.stringify({
        ...r.conflict.existing,
        photos: undefined
    }, null, 2))}</pre><h2>Your version</h2><pre style="white-space:pre-wrap">${esc(JSON.stringify({
        ...r.payload,
        photos: undefined
    }, null, 2))}</pre><button id="backsync">Back to queue</button>`;
    document.querySelector('#backsync').onclick = () => show('sync');
}
nav.onclick = e => {
    const b = e.target.closest('[data-page]');
    if (b && (!['record', 'report-edit'].includes(page) || confirm('Discard unsaved changes?')))
        show(b.dataset.page);
};
window.addEventListener('online', () => {
    connection();
    sync();
});
window.addEventListener('offline', connection);
document.addEventListener('visibilitychange', () => {
    if (!document.hidden)
        sync();
});
setInterval(() => sync(), 60000);
(async () => {
    connection();
    if ('serviceWorker' in navigator)
        await navigator.serviceWorker.register('./sw.js').catch(console.error);
    user = await meta('user');
    projects = await meta('projects') || [];
    if (new URLSearchParams(location.search).has('signed-in')) {
        history.replaceState(null, '', location.pathname);
        try {
            await acceptSignIn(await api('staff-session', {}));
            return;
        }
        catch (error) {
            await login();
            document.querySelector('#message').textContent = error.message;
            return;
        }
    }
    if (user && user.offlineUntil > Date.now()) {
        await show('home');
        if (navigator.onLine) {
            try {
                projects = await api('projects');
                await set('projects', projects);
                if (page === 'home')
                    show('home');
            }
            catch { }
            sync();
        }
    }
    else
        login();
})().catch(e => main.textContent = 'Unable to open local storage: ' + e.message);
// Expose encrypted export and recovery controls for unsynced records.
async function recovery() {
    if (busy) {
        alert('Wait for synchronization to finish.');
        return;
    }
    page = 'recovery';
    nav.hidden = true;
    const rows = (await all()).filter(r => r.status !== 'sent');
    main.innerHTML = `<h1>Recover pending records</h1><p>${rows.length} unsent records on this device. Records cannot be transferred to another staff account. Create an encrypted backup for your administrator before discarding anything.</p><p>Backup includes private photos and consent. Keep the password separate from the file.</p><label>Backup password<input id="backupPass" type="password" minlength="12" autocomplete="new-password"></label><button id="backup" class="wide" ${rows.length ? '' : 'disabled'}>Export encrypted backup</button><p id="recoveryMsg" role="status"></p><label>Type DISCARD to permanently remove unsent records from this device<input id="discardConfirm" autocomplete="off"></label><button id="discard" class="wide secondary" disabled>Discard pending records</button><button id="returnLogin" class="wide secondary">Back to sign in</button>`;
    const msg = document.querySelector('#recoveryMsg'), discard = document.querySelector('#discard');
    let exported = false;
    document.querySelector('#returnLogin').onclick = login;
    document.querySelector('#backup').onclick = async () => {
        try {
            const password = document.querySelector('#backupPass').value;
            if (password.length < 12)
                throw Error('Use at least 12 characters.');
            const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), enc = new TextEncoder();
            const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
            const key = await crypto.subtle.deriveKey({
                name: 'PBKDF2',
                salt,
                iterations: 600000,
                hash: 'SHA-256'
            }, material, {
                name: 'AES-GCM',
                length: 256
            }, false, ['encrypt']);
            const ciphertext = await crypto.subtle.encrypt({
                name: 'AES-GCM',
                iv
            }, key, enc.encode(JSON.stringify({
                version: 1,
                records: rows
            })));
            const blob = new Blob([enc.encode('SRCA1'), salt, iv, ciphertext], { type: 'application/octet-stream' });
            const url = URL.createObjectURL(blob), a = document.createElement('a');
            a.href = url;
            a.download = 'srca-recovery-' + Date.now() + '.srcabackup';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            exported = true;
            discard.disabled = false;
            msg.textContent = 'Backup download requested. Verify the file is saved before discarding.';
        }
        catch (e) {
            msg.textContent = e.message;
        }
    };
    discard.onclick = async () => {
        if (!exported ||
            document.querySelector('#discardConfirm').value !== 'DISCARD' ||
            !confirm('Permanently delete these unsent records? Verify your backup first.'))
            return;
        try {
            for (const r of rows)
                await store('records', 'delete', r.id);
            await set('user', null);
            await set('projects', []);
            user = null;
            projects = [];
            login();
        }
        catch (e) {
            msg.textContent = e.message;
        }
    };
}
// Build category-specific fields from the shared descriptors. Changing an option
// removes inactive answers so stale conditional fields cannot enter a new report.
function setupReportFields(initial) {
    const form = document.querySelector('#entry');
    const type = form.elements.type;
    const host = document.querySelector('#reportFields');
    const metrics = document.querySelector('#metrics');
    let category = initial?.category || '';
    let data = structuredClone(initial?.details || {});
    const emptyItem = () => ({ item: '', quantity: '', unit: '' });
    function render() {
        const visit = type.value === 'Project visit';
        metrics.hidden = metrics.disabled = visit;
        host.hidden = !visit;
        if (!visit) {
            host.innerHTML = '';
            return;
        }
        host.innerHTML = `
            <label>Which category best describes this visit?
                <select id="category" required>
                    <option value="">Choose report category</option>
                    ${ReportFields.categories.map(c => `
                        <option ${c === category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                </select>
            </label>
            <div id="specific"></div>`;
        host.querySelector('#category').onchange = event => {
            category = event.target.value;
            data = {};
            specific();
        };
        specific();
    }
    // Render the repeatable item-and-quantity input controls for the selected activity.
    function itemFields(field, value) {
        const rows = value || [emptyItem()];
        data[field.key] = rows;
        return `
            <fieldset class="distributed-items">
                <legend>${esc(field.label)}</legend>
                <p class="muted">Add a separate line for each kind of item or material.
                    Enter the quantity for each line.</p>
                ${rows.map((row, index) => `
                    <div class="item-row">
                        <strong>Item ${index + 1}</strong>
                        <label>Name of item or material
                            <input required data-row="${index}" data-col="item"
                                maxlength="200" value="${esc(row.item)}" placeholder="e.g. School books">
                        </label>
                        <label>Quantity distributed
                            <input required data-row="${index}" data-col="quantity"
                                type="number" min="1" max="2147483647" step="1" value="${esc(row.quantity)}">
                        </label>
                        <label>Unit ${field.unitRequired === false ? '(optional)' : ''}
                            <input ${field.unitRequired === false ? '' : 'required'} data-row="${index}"
                                data-col="unit" maxlength="200" value="${esc(row.unit)}"
                                placeholder="e.g. books, bags, boxes">
                        </label>
                        <button type="button" data-del="${index}" class="secondary"
                            ${rows.length === 1 ? 'disabled' : ''}>Remove item</button>
                    </div>`).join('')}
                <button type="button" id="addItem" class="wide secondary"
                    ${rows.length >= 30 ? 'disabled' : ''}>Add another item</button>
            </fieldset>`;
    }
    // Build report input markup from the selected category field definitions.
    function fieldMarkup(field) {
        const value = data[field.key];
        if (field.items)
            return itemFields(field, value);
        if (field.multi) {
            return `
                <fieldset><legend>${esc(field.label)}</legend>
                    ${field.options.map(option => `
                        <label><input type="checkbox" data-key="${field.key}" value="${esc(option)}"
                            ${(value || []).includes(option) ? 'checked' : ''}> ${esc(option)}</label>`).join('')}
                </fieldset>`;
        }
        if (field.options) {
            return `<label>${esc(field.label)}
                <select required data-key="${field.key}">
                    <option value="">Choose</option>
                    ${field.options.map(option => `
                        <option ${value === option ? 'selected' : ''}>${esc(option)}</option>`).join('')}
                </select></label>`;
        }
        return `<label>${esc(field.label)}
            <input ${field.optional ? '' : 'required'} data-key="${field.key}"
                ${field.number ? 'type="number" min="0" max="2147483647" step="1"' :
                `maxlength="${field.max || 200}"`} value="${esc(value ?? '')}">
            </label>`;
    }
    // Collect the category-specific answers before the report is saved.
    function specific() {
        const el = host.querySelector('#specific');
        el.innerHTML = ReportFields.fields(category, data).map(fieldMarkup).join('');
        el.querySelectorAll('[data-key]').forEach(input => {
            input.oninput = () => {
                const key = input.dataset.key;
                data[key] = input.type === 'checkbox' ?
                    [...el.querySelectorAll(`[data-key="${key}"]:checked`)].map(item => item.value) :
                    input.type === 'number' && input.value !== '' ? Number(input.value) : input.value;
                if (input.tagName === 'SELECT' || input.type === 'checkbox') {
                    const allowed = ReportFields.fields(category, data).map(field => field.key);
                    data = Object.fromEntries(Object.entries(data).filter(([key]) => allowed.includes(key)));
                    specific();
                    const replacement = [...el.querySelectorAll('[data-key]')].find(item => item.dataset.key === key &&
                        (input.type !== 'checkbox' ||
                            item.value === input.value));
                    replacement?.focus();
                }
            };
        });
        el.querySelectorAll('[data-row]').forEach(input => {
            input.oninput = () => {
                const { row, col } = input.dataset;
                data.items[Number(row)][col] = col === 'quantity' && input.value !== '' ?
                    Number(input.value) : input.value;
            };
        });
        el.querySelectorAll('[data-del]').forEach(button => {
            button.onclick = () => {
                if (data.items.length <= 1)
                    return;
                data.items.splice(Number(button.dataset.del), 1);
                specific();
            };
        });
        const add = el.querySelector('#addItem');
        if (add)
            add.onclick = () => {
                if (data.items.length >= 30)
                    return;
                data.items.push(emptyItem());
                specific();
                el.querySelector(`[data-row="${data.items.length - 1}"][data-col="item"]`)?.focus();
            };
    }
    type.onchange = render;
    render();
    return () => ({
        category,
        details: Object.fromEntries(ReportFields.fields(category, data).map(field => [field.key, data[field.key]]))
    });
}
