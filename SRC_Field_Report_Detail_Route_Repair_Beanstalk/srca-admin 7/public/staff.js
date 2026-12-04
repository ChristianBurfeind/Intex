const form = document.querySelector('#staff-form');
const rows = document.querySelector('#staff-rows');
const feedback = document.querySelector('#staff-feedback');
const save = form.querySelector('button');
const resend = document.querySelector('#resend-invite');
const inviteForm = document.querySelector('#invite-form');
const inviteFeedback = document.querySelector('#invite-feedback');
let cognito = false;

async function request(method, data) {
    const response = await fetch('/api/staff', {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    if (response.status === 401) location.assign('/staff-login');
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Staff request failed.');
    return result;
}

async function load(selected) {
    const { staff, username, cognito: managed, invitationsEnabled } = await request('GET');
    cognito = Boolean(managed);
    document.querySelector('#staff-invitations').hidden = !invitationsEnabled;
    document.querySelector('#demo-name').hidden = cognito;
    document.querySelector('#staff-email-label').textContent = cognito ? 'Email' : 'Email (optional)';
    form.elements.name.disabled = cognito;
    form.elements.email.readOnly = cognito;
    for (const [id, field] of [['first-name', 'firstName'], ['last-name', 'lastName'], ['field-access', 'fieldAccess']]) {
        document.querySelector('#' + id).hidden = !cognito;
        form.elements[field].disabled = !cognito;
    }
    rows.replaceChildren();
    save.disabled = true;
    resend.hidden = true;
    function select(account) {
        for (const field of ['username', 'name', 'email', 'role', 'active', 'firstName', 'lastName', 'fieldAccess']) {
            form.elements[field].value = account[field] ?? '';
        }
        const ownAccount = account.username === username;
        form.elements.role.disabled = ownAccount;
        form.elements.active.disabled = ownAccount;
        form.elements.fieldAccess.disabled = !cognito || ownAccount;
        resend.hidden = !(invitationsEnabled && account.active);
        save.disabled = false;
    }
    for (const account of staff) {
        const row = rows.insertRow();
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = account.name;
        button.onclick = () => { feedback.textContent = ''; select(account); };
        row.insertCell().append(button);
        row.insertCell().textContent = account.role;
        row.insertCell().textContent = account.active ? 'Active' : 'Disabled';
    }
    const initial = staff.find(account => account.username === selected) ?? staff[0];
    if (initial) select(initial);
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    save.disabled = true;
    feedback.textContent = '';
    try {
        const data = Object.fromEntries(new FormData(form));
        data.role = form.elements.role.value;
        data.active = form.elements.active.value === 'true';
        if (cognito) data.fieldAccess = form.elements.fieldAccess.value === 'true';
        await request('PATCH', data);
        await load(data.username);
        feedback.textContent = 'Staff account updated.';
    } catch (error) {
        feedback.textContent = error.message;
    } finally {
        save.disabled = false;
    }
});

inviteForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = inviteForm.querySelector('button');
    button.disabled = true;
    inviteFeedback.textContent = '';
    try {
        const data = Object.fromEntries(new FormData(inviteForm));
        data.fieldAccess = inviteForm.elements.fieldAccess.checked;
        const result = await request('POST', data);
        inviteForm.reset();
        inviteFeedback.textContent = result.invited
            ? 'Invitation requested through Cognito.'
            : 'Account linked. Delivery could not be confirmed. Select the account to resend.';
        await load(result.username);
    } catch (error) {
        inviteFeedback.textContent = error.message;
    } finally {
        button.disabled = false;
    }
});

resend.onclick = async () => {
    resend.disabled = true;
    feedback.textContent = '';
    try {
        await request('POST', { action: 'resend', username: form.elements.username.value });
        feedback.textContent = 'Invitation requested through Cognito.';
    } catch (error) {
        feedback.textContent = error.message;
    } finally {
        resend.disabled = false;
    }
};
load().catch(error => { feedback.textContent = error.message; });
