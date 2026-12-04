// Load editable website content and send staff changes to the authorized API.
const form = document.querySelector('#content-form');
const fieldset = form.querySelector('fieldset');
const feedback = document.querySelector('#content-feedback');
const history = document.querySelector('#history');
const inputs = document.querySelector('#editor-fields');
const title = document.querySelector('#editor-page-title');
const tabs = [...document.querySelectorAll('[data-page]')];
const preview = document.querySelector('#site-preview');
function photoUrl(key){return !key ? '' : key.includes('/') ? '/editor-s3-photo/' + key : '/editor-photo/' + encodeURIComponent(key);}
const visualFeedback = document.querySelector('#visual-feedback');
const publicLink = document.querySelector('#open-public-page');
const pageUrls = {home:'/', about:'/about', 'our-work':'/our-work', 'impact-map':'/impact-map',contact:'/contact',accountability:'/accountability',businesses:'/businesses','university-projects':'/university-projects','get-involved':'/get-involved',inquiry:'/inquiry',privacy:'/privacy'};
const selectors = {
 home: {headline:'.hero-text h1', mission:'.mission .intro', education:'.pillar-section .pillars article:nth-child(1) p', basicNeeds:'.pillar-section .pillars article:nth-child(2) p', jobCreation:'.pillar-section .pillars article:nth-child(3) p', photo:'.hero-art',communityPhoto:'.home-community-photo img'},
 about: {intro:'.pagehead .wrap > p', history:'.sections .split > div > p:not(.eyebrow)', photo:'.founders-photo'},
 'our-work': {intro:'.pagehead .wrap > p'}, 'impact-map': {intro:'.pagehead .wrap > p'},
 contact: {
    intro: '.pagehead .wrap > p',
    officeAddress: '[data-office-field="officeAddress"]',
    officeEmail: '[data-office-field="officeEmail"]',
    officePhone1: '[data-office-field="officePhone1"]',
    officePhone2: '[data-office-field="officePhone2"]',
    officeHours: '[data-office-field="officeHours"]',
 }, accountability:{intro:'.pagehead .wrap > p',funding:'.sections .split > div > p:nth-of-type(1)',oversight:'.sections .split > div > p:nth-of-type(2)'},
 businesses:{intro:'.pagehead .wrap > p',businessHeading:'.sections section h2',businessBody:'.sections section p:nth-of-type(1)',businessNote:'.sections section p:nth-of-type(2)',photo:'.editor-featured-photo'},
 'university-projects':{intro:'.pagehead .wrap > p',processHeading:'.sections section:last-child h2',processIntro:'.sections section:last-child .steps li:last-child',photo:'.editor-featured-photo'},
 'get-involved':{intro:'.pagehead .wrap > p'},
 inquiry:{intro:'.pagehead .wrap > p',formHeading:'.inquiry-page form h2',formHelp:'.inquiry-page form .fine'},
 privacy:{intro:'.pagehead .wrap > p',privacyContact:'.sections section:nth-of-type(1) p',privacyPhotos:'.sections section:nth-of-type(2) p',privacyCookies:'.sections section:nth-of-type(3) p'}
};
let previewReady = false;
// Each contact field appears twice on the Contact preview (body and footer).
// Update all matching nodes while leaving other page selectors unchanged.
function syncPreview() {
    if (!previewReady) return;
    const doc = preview.contentDocument;
    if (!doc) return;
    for (const [name, selector] of Object.entries(selectors[page] || {})) {
        const input = form.elements.namedItem(name);
        if (!input) continue;
        const nodes = page === 'contact' && name.startsWith('office')
            ? doc.querySelectorAll(selector) : [doc.querySelector(selector)];
        for (const node of nodes) {
            if (!node) continue;
            node.dataset.srcaEditable = name;
            if (!node.dataset.srcaOriginalSrc && node.tagName === 'IMG')
                node.dataset.srcaOriginalSrc = node.getAttribute('src') || '';
            node.style.outline = '2px dashed #16826b';
            node.style.outlineOffset = '4px';
            node.style.cursor = 'pointer';
            node.title = 'Click to edit ' + (fields[name] || name);
            if (!['photo', 'communityPhoto'].includes(name)) {
                node.textContent = input.value;
                if (name === 'officeEmail') node.href = 'mailto:' + input.value;
                if (name === 'officePhone1' || name === 'officePhone2')
                    node.href = 'tel:' + input.value.replace(/[^+0-9]/g, '');
            } else {
                const source = photoUrl(input.value);
                node.src = source || node.dataset.srcaOriginalSrc || node.src;
            }
        }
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
   // Keep native details/summary interactions working, including the Explore dropdown.
   // Page links switch editor tabs; other links and actions cannot mutate the public site in preview.
   doc.addEventListener('click', event => {
     if (event.target.closest('[data-srca-editable]')) return;
     const link=event.target.closest('a');
     if(link){event.preventDefault();event.stopPropagation();
       const dest=new URL(link.href,location.origin);
       const slug=Object.keys(pageUrls).find(k=>pageUrls[k]===dest.pathname);
       if(slug){const tab=tabs.find(t=>t.dataset.page===slug);if(tab)load(tab);}
       else visualFeedback.textContent='This page is not editable here. Use Open public page to view it.';
     } else if(event.target.closest('summary')) { /* Native Explore and mobile navigation toggles remain usable. */ }
     else if(event.target.closest('button,input,form')){event.preventDefault();event.stopPropagation();}
   },true);
   syncPreview();
 } catch {visualFeedback.textContent = 'Preview unavailable; use the editor fields below.';}
});
inputs.addEventListener('input', syncPreview);
inputs.addEventListener('change', syncPreview);

const fields = {
    headline: 'Headline', mission: 'Mission', education: 'Education description',
    basicNeeds: 'Basic needs description', jobCreation: 'Job creation description',
    intro: 'Page introduction', officeAddress:'Office mailing and street address',officeEmail:'Office email',officePhone1:'Primary phone',officePhone2:'Secondary phone', officeHours:'Business hours (include local time zone)', history: 'Organization history', photo: 'Featured photo', communityPhoto:'Community photo', funding:'Where the money goes',oversight:'Funding and reporting',businessHeading:'Business section heading',businessBody:'Business section description',businessNote:'Business partnership message',processHeading:'University project process heading',processIntro:'Milestone reporting description',formHeading:'Inquiry form heading',formHelp:'Inquiry form instructions',privacyContact:'Privacy: contact information',privacyPhotos:'Privacy: photos and locations',privacyCookies:'Privacy: cookies',
    photoAlt: 'Featured photo description for screen readers',communityPhotoAlt:'Community photo description for screen readers',
};
let page = 'home';
let revision;
let requestId = 0;
let editable = false;
let saving = false;
// Send editor API requests to load or save the selected website content.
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
        const isPhoto = ['photo','communityPhoto'].includes(name);
        const input = document.createElement(['headline','photoAlt','communityPhotoAlt'].includes(name) || isPhoto ? 'input' : 'textarea');
        input.name = name;
        if(isPhoto){ input.type='hidden'; }
        else {
            input.required = !['photoAlt','communityPhotoAlt','history'].includes(name);
            input.maxLength = name === 'headline' ? 160 : name === 'history' ? 4000 : 1200;
        }
        input.value = value;
        label.append(input);
        inputs.append(label);
        if(isPhoto){
            const picker=document.createElement('div');picker.className='editor-photo-picker';
            const grid=document.createElement('div');grid.className='editor-photo-grid';
            grid.setAttribute('role','group');grid.setAttribute('aria-label','Choose '+(fields[name]||name));
            const choices=[{key:'',label:'Keep original photo'},...(state.photos||[]).map(key=>({key,label:'Website photo'})),...(state.s3Photos||[]).map(key=>({key,label:'S3 photo'}))];
            const renderChoices=()=>{
              grid.replaceChildren();
              for(const choice of choices){
                const button=document.createElement('button');button.type='button';button.className='editor-photo-choice';
                button.setAttribute('aria-pressed',String(input.value===choice.key));
                if(choice.key){const img=document.createElement('img');img.src=photoUrl(choice.key);img.alt='';img.loading='lazy';button.append(img);}
                else {const span=document.createElement('span');span.className='editor-original-photo';span.textContent='Original';button.append(span);}
                const caption=document.createElement('span');caption.textContent=choice.label;button.append(caption);
                button.addEventListener('click',()=>{input.value=choice.key;renderChoices();syncPreview();});
                grid.append(button);
              }
            };
            renderChoices();picker.append(grid);
            const uploadLabel=document.createElement('label');uploadLabel.textContent='Or upload a new photo (JPG, PNG or WebP; maximum 5 MB)';
            const file=document.createElement('input');file.type='file';file.accept='image/jpeg,image/png,image/webp';
            uploadLabel.append(file);picker.append(uploadLabel);
            const uploadStatus=document.createElement('p');uploadStatus.setAttribute('role','status');picker.append(uploadStatus);
            inputs.append(picker);
            file.addEventListener('change',async()=>{
              const selected=file.files?.[0];if(!selected)return;
              if(selected.size>5_000_000 || !['image/jpeg','image/png','image/webp'].includes(selected.type)) {uploadStatus.textContent='Choose a JPG, PNG or WebP image smaller than 5 MB.';return;}
              uploadStatus.textContent='Uploading photo…';file.disabled=true;
              try {
                const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(selected);});
                const result=await request('/api/admin/website-media','POST',{data,mime:selected.type});
                choices.unshift({key:result.key,label:'New upload'});input.value=result.key;
                renderChoices();syncPreview();uploadStatus.textContent='Photo uploaded. Save Draft or Publish Page to use it.';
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
