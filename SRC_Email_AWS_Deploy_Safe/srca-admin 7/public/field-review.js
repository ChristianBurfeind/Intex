const endpoint = '/api/admin/field-review';
const list = document.querySelector('#reports');
const status = document.querySelector('#review-status');

async function request(options) {
  const response = await fetch(endpoint, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

async function refresh(message) {
  const reports = await request();
  list.replaceChildren();
  status.textContent = message ?? (reports.length ? reports.length+' pending '+(reports.length === 1 ? 'report' : 'reports') : 'No pending reports.');
  for (const report of reports) {
    const card = document.createElement('article');
    card.className = 'card review-report';
    const title = document.createElement('h3');
    title.textContent = report.project;
    const details = document.createElement('p');
    details.textContent = [report.category, report.visit_date.slice(0,10),
      'People served: '+(report.people_served ?? 'Not reported'), report.sync_status].filter(Boolean).join(' · ');
    const note = document.createElement('p');
    note.textContent = report.note || 'No note recorded.';
    details.className = 'review-details';
    note.className = 'review-note';
    card.append(title,details,note);
    const actions = document.createElement('div');
    actions.className = 'actions review-actions';
    for (const [decision,label] of [['approved','Approve'],['rejected','Reject']]) {
      const button = document.createElement('button');
      button.textContent = label;
      button.disabled = report.sync_status !== 'synced';
      button.onclick = async () => {
        card.querySelectorAll('button').forEach(control => control.disabled = true);
        try {
          await request({method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({entryRef:report.entry_ref,reviewNo:report.review_no,decision})});
          await refresh('Report '+decision+'.');
        } catch (error) {
          status.textContent = error.message;
          card.querySelectorAll('button').forEach(control => control.disabled = false);
        }
      };
      if (decision === 'approved') button.className = 'primary';
      actions.append(button);
    }
    card.append(actions);
    list.append(card);
  }
}

refresh().catch(error => status.textContent = error.message);
