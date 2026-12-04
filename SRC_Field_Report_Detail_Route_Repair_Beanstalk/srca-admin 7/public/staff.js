// Load and manage staff accounts through authorized administrative routes.
const form = document.querySelector('#staff-form');
const rows = document.querySelector('#staff-rows');
const feedback = document.querySelector('#staff-feedback');
const save = form.querySelector('button');
// Send staff account management requests to the administrative API.
async function request(method, data) {
    const response = await fetch('/api/staff', {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    if (response.status === 401)
        location.assign('/staff-login');
    const result = await response.json();
    if (!response.ok)
        throw new Error(result.error);
    return result;
}
async function load(selected) {
    const { staff, username } = await request('GET');
    rows.replaceChildren();
    function select(account) {
        for (const field of ['username', 'name', 'email', 'role', 'active']) {
            form.elements[field].value = account[field];
        }
        form.elements.role.disabled = account.username === username;
        form.elements.active.disabled = account.username === username;
        save.disabled = false;
    }
    for (const account of staff) {
        const row = rows.insertRow();
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = account.name;
        button.onclick = () => {
            feedback.textContent = '';
            select(account);
        };
        row.insertCell().append(button);
        row.insertCell().textContent = account.role;
        row.insertCell().textContent = account.active ? 'Active' : 'Disabled';
    }
    select(staff.find(account => account.username === selected) ?? staff[0]);
}
form.addEventListener('submit', async (event) => {
    event.preventDefault();
    save.disabled = true;
    feedback.textContent = '';
    try {
        const data = Object.fromEntries(new FormData(form));
        data.role = form.elements.role.value;
        data.active = form.elements.active.value === 'true';
        await request('PATCH', data);
        await load(data.username);
        feedback.textContent = 'Staff account updated.';
    }
    catch (error) {
        feedback.textContent = error.message;
    }
    finally {
        save.disabled = false;
    }
});
load().catch(error => feedback.textContent = error.message);
