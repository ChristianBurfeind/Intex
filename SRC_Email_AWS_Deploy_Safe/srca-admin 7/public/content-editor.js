// Load editable website content and send staff changes to the authorized API.
const form = document.querySelector('#content-form');
const fieldset = form.querySelector('fieldset');
const feedback = document.querySelector('#content-feedback');
const history = document.querySelector('#history');
const inputs = document.querySelector('#editor-fields');
const title = document.querySelector('#editor-page-title');
const tabs = [...document.querySelectorAll('[data-page]')];
const fields = {
    headline: 'Headline', mission: 'Mission', education: 'Education description',
    basicNeeds: 'Basic needs description', jobCreation: 'Job creation description',
    intro: 'Page introduction', history: 'Organization history', photo: 'Page photo',
    photoAlt: 'Photo description for screen readers',
};
let page = 'home';
let revision;
let requestId = 0;
let editable = false;
let saving = false;
async function request(path, method, data) {
    const response = await fetch(path, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    if (response.status === 401)
        location.assign('/staff-login');
    const result = await response.json();
    if (!response.ok)
        throw new Error(result.error);
    return result;
}
function render(state) {
    revision = state.revision;
    inputs.replaceChildren();
    for (const [name, value] of Object.entries(state.draft)) {
        const label = document.createElement('label');
        label.textContent = fields[name];
        const input = document.createElement(name === 'photo' ? 'select' : ['headline',
            'photoAlt'].includes(name) ? 'input' : 'textarea');
        input.name = name;
        if (name === 'photo') {
            input.append(new Option('Use the original photo', ''));
            for (const filename of state.photos ?? []) {
                const caption = filename.replace(/\.webp$/, '').replaceAll('-', ' ');
                input.append(new Option(caption, filename));
            }
        }
        else {
            input.required = !['photoAlt', 'history'].includes(name);
            input.maxLength = name === 'headline' ? 160 : name === 'history' ? 4000 : 600;
        }
        input.value = value;
        label.append(input);
        inputs.append(label);
        if (name === 'photo') {
            const photo = document.createElement('img');
            photo.alt = 'Selected photo preview';
            photo.className = 'editor-photo-preview';
            const preview = () => {
                photo.hidden = !input.value;
                if (input.value)
                    photo.src = '/editor-photo/' + encodeURIComponent(input.value);
                else
                    photo.removeAttribute('src');
            };
            input.addEventListener('change', preview);
            preview();
            inputs.append(photo);
        }
    }
    history.replaceChildren();
    if (!state.history.length)
        history.textContent = 'No versions published yet.';
    for (const version of state.history) {
        const item = document.createElement('details');
        const summary = document.createElement('summary');
        const copy = document.createElement('p');
        summary.textContent = ['Version ' + version.revision,
        version.by,
        new Date(version.at).toLocaleString()].join(' · ');
        copy.textContent = Object.entries(version.content).filter(([, value]) => value).map(([name, value]) => fields[name] + ': ' + value).join('\n');
        copy.className = 'editor-history-copy';
        item.append(summary, copy);
        history.append(item);
    }
}
async function load(tab) {
    if (saving)
        return;
    const id = ++requestId;
    page = tab.dataset.page;
    title.textContent = tab.textContent;
    tabs.forEach(item => item.setAttribute('aria-pressed', String(item === tab)));
    fieldset.disabled = true;
    inputs.replaceChildren();
    history.replaceChildren();
    feedback.textContent = 'Loading page…';
    try {
        const state = await request('/api/admin/content/' + page, 'GET');
        if (id !== requestId)
            return;
        render(state);
        editable = state.role !== 'viewer' && !state.readOnly;
        fieldset.disabled = !editable;
        feedback.textContent = editable ? '' : 'Sign in with an editor account to edit this page.';
    }
    catch (error) {
        if (id === requestId)
            feedback.textContent = error.message;
    }
}
for (const tab of tabs)
    tab.addEventListener('click', () => load(tab));
form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!editable || saving)
        return;
    const publish = event.submitter?.value === 'publish';
    const content = Object.fromEntries(new FormData(form));
    const endpoint = '/api/admin/content/' + page;
    saving = true;
    fieldset.disabled = true;
    feedback.textContent = '';
    try {
        render(await request(publish ? endpoint + '/publish' : endpoint, publish ? 'POST' : 'PUT', {
            revision,
            content
        }));
        feedback.textContent = publish ? 'Page published.' : 'Draft saved.';
    }
    catch (error) {
        feedback.textContent = error.message;
    }
    finally {
        saving = false;
        fieldset.disabled = false;
    }
});
load(tabs[0]);
