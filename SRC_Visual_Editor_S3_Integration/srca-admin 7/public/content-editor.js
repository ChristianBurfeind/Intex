// Load editable website content and send staff changes to the authorized API.
const form = document.querySelector('#content-form');
const fieldset = form.querySelector('fieldset');
const feedback = document.querySelector('#content-feedback');
const history = document.querySelector('#history');
const inputs = document.querySelector('#editor-fields');
const title = document.querySelector('#editor-page-title');
const tabs = [...document.querySelectorAll('[data-page]')];
const preview = document.querySelector('#site-preview');
const visualFeedback = document.querySelector('#visual-feedback');
const publicLink = document.querySelector('#open-public-page');
const pageUrls = {home:'/', about:'/about', 'our-work':'/our-work', 'impact-map':'/impact-map'};
const selectors = {
 home: {headline:'.hero-text h1', mission:'.mission .intro', education:'.pillar-section .pillars article:nth-child(1) p', basicNeeds:'.pillar-section .pillars article:nth-child(2) p', jobCreation:'.pillar-section .pillars article:nth-child(3) p', photo:'.hero-art'},
 about: {intro:'.pagehead .wrap > p', history:'.sections .split > div > p:not(.eyebrow)', photo:'.founders-photo'},
 'our-work': {intro:'.pagehead .wrap > p'}, 'impact-map': {intro:'.pagehead .wrap > p'}
};
let previewReady = false;
function syncPreview() {
 if (!previewReady) return;
 const doc = preview.contentDocument;
 if (!doc) return;
 for (const [name, selector] of Object.entries(selectors[page] || {})) {
   const node = doc.querySelector(selector), input = form.elements.namedItem(name);
   if (!node || !input) continue;
   node.dataset.srcaEditable = name;
   node.style.outline = '2px dashed #16826b';
   node.style.outlineOffset = '4px';
   node.style.cursor = 'pointer';
   node.title = 'Click to edit ' + (fields[name] || name);
   if (name !== 'photo') node.textContent = input.value;
   else if (input.value) node.src = input.value.includes('/') ? '/editor-s3-photo/' + input.value : '/editor-photo/' + encodeURIComponent(input.value);
 }
}
preview.addEventListener('load', () => {
 previewReady = true;
 try {
   const doc = preview.contentDocument;
   doc.addEventListener('click', event => {
     const node = event.target.closest('[data-srca-editable]');
     if (!node) return;
     event.preventDefault(); event.stopPropagation();
     const input = form.elements.namedItem(node.dataset.srcaEditable);
     if (input) {input.focus(); input.scrollIntoView({block:'center',behavior:'smooth'}); visualFeedback.textContent = 'Editing ' + (fields[input.name] || input.name) + '.';}
   }, true);
   // Do not let navigation within the editing frame submit forms or leave the selected page.
   doc.addEventListener('click', event => {if (event.target.closest('a,button')) {event.preventDefault();event.stopPropagation();}}, true);
   syncPreview();
 } catch {visualFeedback.textContent = 'Preview unavailable; use the editor fields below.';}
});
inputs.addEventListener('input', syncPreview);
inputs.addEventListener('change', syncPreview);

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
            for (const key of state.s3Photos ?? []) input.append(new Option('S3: ' + key, key));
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
                    photo.src = input.value.includes('/') ? '/editor-s3-photo/' + input.value : '/editor-photo/' + encodeURIComponent(input.value);
                else
                    photo.removeAttribute('src');
            };
            input.addEventListener('change', preview);
            preview();
            inputs.append(photo);
            const uploadLabel=document.createElement('label');
            uploadLabel.textContent='Upload a new photo from your computer (JPG, PNG or WebP; maximum 5 MB)';
            const file=document.createElement('input'); file.type='file'; file.accept='image/jpeg,image/png,image/webp';
            uploadLabel.append(file);inputs.append(uploadLabel);
            const uploadStatus=document.createElement('p'); uploadStatus.setAttribute('role','status');inputs.append(uploadStatus);
            file.addEventListener('change',async()=>{
              const selected=file.files?.[0];if(!selected)return;
              if(selected.size>5_000_000 || !['image/jpeg','image/png','image/webp'].includes(selected.type)) {uploadStatus.textContent='Choose a JPG, PNG or WebP image smaller than 5 MB.';return;}
              uploadStatus.textContent='Uploading photo…';file.disabled=true;
              try {
                const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(selected);});
                const result=await request('/api/admin/website-media','POST',{data,mime:selected.type});
                input.add(new Option('S3: '+result.key,result.key));input.value=result.key;
                preview();syncPreview();uploadStatus.textContent='Photo uploaded. Save Draft or Publish Page to use it.';
              } catch(error){uploadStatus.textContent='Upload failed: '+error.message;}
              finally{file.disabled=false;file.value='';}
            });
        }
    }
    syncPreview();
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
    previewReady = false;
    preview.src = pageUrls[page];
    publicLink.href = pageUrls[page];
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
        if (publish) {previewReady = false; preview.src = pageUrls[page] + '?editorPreview=' + Date.now();}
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
