// Read field reports or handle their review and correction actions with staff authorization.
// Review actual report content and version history before deciding.
const endpoint = '/api/admin/field-review';
const list = document.querySelector('#reports');
const status = document.querySelector('#review-status');
const { node, button, display, view, edit } = ReportEditor;
// Request report details or submit a staff review action through the report API.
async function request(data, query = '') {
    const response = await fetch(endpoint + query, data ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    } : {});
    const result = await response.json();
    if (!response.ok && !(response.status === 409 && result.conflict))
        throw Error(result.error || 'Request failed');
    return result;
}
async function refresh(message) {
    const reports = await request();
    list.replaceChildren();
    status.textContent = message || `${reports.length} reports`;
    for (const report of reports) {
        const card = node('article', null, list);
        card.className = 'card review-report';
        node('h3', report.project, card);
        node('p', [report.visit_date,
        report.category,
        report.review_status,
        report.sync_status].filter(Boolean).join(' · '), card);
        button(card, 'View report', () => open(report.entry_ref).catch(e => status.textContent = e.message));
    }
}
async function open(ref) {
    const query = '?entry=' + encodeURIComponent(ref);
    const report = await request(null, query);
    list.replaceChildren();
    status.textContent = 'Report details';
    button(list, 'Back to reports', () => refresh().catch(e => status.textContent = e.message));
    node('h2', report.project, list);
    node('p', `${report.status || 'Unknown status'} · ${report.syncStatus} · Version ${report.currentVersion}`, list);
    node('p', 'Recorded by ' + report.recordedBy, list);
    const source = version => index => endpoint + query + '&version=' + version + '&photo=' + index;
    view(list, report.payload || report.legacy, source(report.currentVersion));
    const controls = node('div', null, list);
    controls.className = 'actions review-actions';
    if (report.payload && report.syncStatus === 'synced')
        button(controls, 'Edit report', () => {
            controls.replaceChildren();
            let editId = crypto.randomUUID(), last = '';
            edit(controls, report.payload, async (changes) => {
                const signature = JSON.stringify(changes);
                if (last && last !== signature)
                    editId = crypto.randomUUID();
                last = signature;
                const result = await request({
                    action: 'edit',
                    entryRef: ref,
                    baseVersion: report.currentVersion,
                    editId,
                    changes
                });
                await open(ref);
                status.textContent = result.conflict ? 'Both versions preserved for review.' : 'Correction saved; renewed approval required.';
            }, () => open(ref));
        });
    if (report.status === 'pending' && report.syncStatus === 'synced')
        for (const decision of ['approved', 'rejected']) {
            button(controls, decision === 'approved' ? 'Approve this version' : 'Reject this version', async () => {
                if (!confirm('Confirm ' + decision + ' for version ' + report.currentVersion + '?'))
                    return;
                try {
                    await request({
                        entryRef: ref,
                        reviewNo: report.reviewNo,
                        currentVersion: report.currentVersion,
                        decision
                    });
                    await refresh('Report ' + decision + '.');
                }
                catch (e) {
                    status.textContent = e.message;
                }
            });
        }
    node('h3', 'Version history', list);
    const openConflicts = report.conflicts.filter(c => !c.resolved_at);
    for (const version of report.history) {
        const details = node('details', null, list);
        node('summary', `Version ${version.version} · ${version.author} · ${version.submittedAt}`, details);
        view(details, version.payload, source(version.version));
        if (openConflicts.length &&
            (version.version === report.currentVersion ||
                openConflicts.some(c => c.right_version_no === version.version))) {
            button(details, 'Choose this version for review', async () => {
                if (!confirm('Keep this version? All versions remain in history and approval is required again.'))
                    return;
                try {
                    await request({
                        action: 'resolve',
                        entryRef: ref,
                        version: version.version,
                        currentVersion: report.currentVersion,
                        reviewNo: report.reviewNo,
                        conflictNo: Math.max(...openConflicts.map(c => c.conflict_no))
                    });
                    await open(ref);
                }
                catch (e) {
                    status.textContent = e.message;
                }
            });
        }
    }
    node('h3', 'Review history', list);
    display(list, report.reviews);
    if (report.stories?.length) {
        node('h3', 'Associated stories', list);
        display(list, report.stories);
    }
}
// Allow the private photo inventory to link directly to its originating report.
const linkedEntry = typeof location !== 'undefined' && new URLSearchParams(location.search).get('entry');
(linkedEntry ? open(linkedEntry) : refresh()).catch(e => status.textContent = e.message);
