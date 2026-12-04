// Manage project and business listings from the staff browser interface.
const form = document.querySelector('#listing-form');
const fields = form.querySelector('fieldset');
const feedback = document.querySelector('#listing-feedback');
const list = document.querySelector('#listings');
const endpoint = '/api/admin/listings';
function updateFields() {
    const business = form.elements.kind.value === 'businesses';
    for (const [id, show] of [['business-fields', business], ['project-fields', !business]]) {
        const group = document.getElementById(id);
        group.hidden = !show;
        group.disabled = !show;
    }
    document.querySelector('#description-label').textContent = business ? 'What the business does' : 'Project overview';
}
form.elements.kind.addEventListener('change', updateFields);
async function request(path, method, data) {
    const response = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    });
    if (response.status === 401)
        location.assign('/staff-login');
    const result = await response.json();
    if (!response.ok)
        throw new Error(result.error);
    return result;
}
async function load() {
    const { entries, role, pillars } = await request(endpoint, 'GET');
    const editable = role !== 'viewer';
    fields.disabled = !editable;
    form.elements.pillar.replaceChildren(...pillars.map(pillar => new Option(pillar)));
    list.replaceChildren();
    if (!entries.length)
        list.textContent = 'No listings yet.';
    if (!editable)
        feedback.textContent = 'Viewer access is read-only.';
    for (const entry of entries) {
        const row = document.createElement('div');
        row.className = 'entry';
        const name = document.createElement('strong');
        name.textContent = entry.name;
        const summary = document.createElement('p');
        summary.textContent = [entry.kind === 'businesses' ? 'Business' : 'Project',
        entry.location,
        entry.pillar,
        entry.publishedAt ? 'Published' : 'Draft'].join(' · ');
        const description = document.createElement('p');
        description.textContent = entry.description;
        row.append(name, summary, description);
        if (editable && !entry.publishedAt) {
            const button = document.createElement('button');
            button.textContent = 'Publish';
            button.setAttribute('aria-label', 'Publish ' + entry.name);
            button.onclick = async () => {
                button.disabled = true;
                try {
                    await request(endpoint + '/' + entry.id + '/publish', 'POST');
                    await load();
                    feedback.textContent = entry.name + ' is live.';
                }
                catch (error) {
                    feedback.textContent = error.message;
                    button.disabled = false;
                }
            };
            row.append(button);
        }
        list.append(row);
    }
}
form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (data.kind === 'businesses')
        data.employees = Number(data.employees);
    else {
        data.photoConsent = data.photoConsent === 'on';
        data.storyConsent = data.storyConsent === 'on';
    }
    fields.disabled = true;
    try {
        await request(endpoint, 'POST', data);
        form.reset();
        updateFields();
        await load();
        feedback.textContent = 'Draft saved.';
    }
    catch (error) {
        feedback.textContent = error.message;
        fields.disabled = false;
    }
});
load().catch(error => feedback.textContent = error.message);
