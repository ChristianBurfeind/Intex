const $ = (selector) => document.querySelector(selector);
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
const options = (items, selected) => items.map(item =>
  '<option'+(item===selected?' selected':'')+'>'+escapeHtml(item)+'</option>'
).join('');
async function api(path, method='GET', data) {
  const response = await fetch(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result = await response.json();
  if (response.status === 401 && $('#rows')) location.assign('/staff-login');
  if (!response.ok) throw new Error(result.error);
  return result;
}
function submit(form, action, onSuccess, feedback) {
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const button = form.querySelector('button:not([type=button])');
    button.disabled = true;
    feedback.textContent = '';
    try {
      const result = await action(Object.fromEntries(new FormData(form)));
      await onSuccess(result);
    } catch(error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}
const inquiry = $('#inquiry-form');
if (inquiry) submit(inquiry, data=>api('/api/inquiry','POST',data), () => {
  inquiry.reset();
  inquiry.querySelector('.error').textContent = 'Thank you. We received your inquiry.';
},inquiry.querySelector('.error'));

if ($('#rows')) initCrm().catch(error=>$('#feedback').textContent=error.message);

function mountInquiryAi(detail, contact) {
  detail.insertAdjacentHTML('beforeend',`<section class="entry" aria-label="Inquiry assistance">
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
  const endpoint = '/api/contacts/'+encodeURIComponent(contact.id)+'/ai';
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
    if (!record) return;
    const form = document.createElement('form');
    const heading = document.createElement('p');
    const suggestion = record.suggestion;
    const label = (items, code) => items.find(item=>item.code===code)?.label || code || 'Unassigned';
    heading.textContent = 'AI suggested: '+[
      label(choices.types,suggestion.type),label(choices.pillars,suggestion.pillar),
      suggestion.value+' value',suggestion.spam?'Flagged as spam':'No spam flag',
      label(choices.staff,suggestion.owner)
    ].join(' · ');
    form.append(heading);
    const selected = record.reviewed || suggestion;
    const fields = [
      ['Type','type',choices.types],['Pillar','pillar',choices.pillars],
      ['Likely value','value',choices.values.map(code=>({code,label:code}))],
      ['Spam','spam',[{code:'false',label:'No'},{code:'true',label:'Yes'}]],
      ['Suggested owner','owner',[{code:'',label:'Unassigned'},...choices.staff]]
    ];
    for (const [title,key,items] of fields) {
      const field = document.createElement('label');
      const select = document.createElement('select');
      select.name = key;
      for (const item of items) {
        select.add(new Option(item.label,item.code,false,String(selected[key] ?? '')===item.code));
      }
      field.append(title,select);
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
      perform(button,async () => {
        const result = await api(endpoint+'/review','POST',decision);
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
    if (busy) return;
    busy = true;
    button.disabled = true;
    status.textContent = 'Working…';
    try { await action(); }
    catch (error) { status.textContent = error.message; }
    finally { busy = false; button.disabled = false; }
  }
  triage.onclick = () => perform(triage,async () => {
    const result = await api(endpoint+'/triage','POST',{});
    status.textContent = 'Triage ready for review.';
    show(result.record);
  });
  draft.onclick = () => {
    if (text.value.trim() && !confirm('Replace the current reply text?')) return;
    return perform(draft,async () => {
      text.value = (await api(endpoint+'/draft','POST',{})).draft;
      status.textContent = 'Draft generated. Review and edit before sending.';
    });
  };
  send.onclick = () => {
    if (!text.value.trim()) { status.textContent = 'Enter a reply first.'; return; }
    if (!confirm('Send this reply to '+contact.email+'?')) return;
    return perform(send,async () => {
      const result = await api(endpoint+'/send','POST',{body:text.value,approved:true});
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

async function initCrm() {
  let model = await api('/api/contacts');
  const editable = !model.readOnly && model.role !== 'viewer';
  $('#staff-role').textContent = model.role[0].toUpperCase() + model.role.slice(1);
  $('#add').hidden = !editable;
  $('#staff-link').hidden = model.role !== 'admin';
  $('#export').hidden = model.role !== 'admin';
  $('#logout').onclick = async () => {
    try {
      const { redirectTo } = await api('/api/auth/logout', 'POST');
      location.assign(redirectTo || '/staff-login');
    } catch (error) {
      $('#feedback').textContent = error.message;
    }
  };
  let view = new URLSearchParams(location.search).get('view') === 'inquiries' ? 'open' : 'all';
  let selected = model.contacts[0]?.id;
  const fields = {type:'types',status:'statuses',pillar:'pillars',owner:'owners'};
  const feedback = $('#feedback');
  for (const [field,key] of Object.entries(fields)) {
    $('#'+field).innerHTML = '<option value="">All</option>'+options(model[key]);
    $('#'+field).addEventListener('change',render);
  }
  $('#search').addEventListener('input',render);
  $('#reset').onclick = () => {
    for (const field of ['search',...Object.keys(fields)]) $('#'+field).value = '';
    view = 'all';
    render();
  };
  document.addEventListener('click', event=>{
    const button = event.target.closest('button[data-view]');
    if (!button) return;
    view=button.dataset.view;
    render();
  });
  const dialog = $('#contact-dialog');
  const contactForm = $('#contact-form');
  contactForm.elements.type.innerHTML = options(model.types);
  contactForm.elements.pillar.innerHTML = options(model.pillars);
  $('#add').onclick = () => {
    contactForm.reset();
    contactForm.querySelector('.error').textContent='';
    dialog.showModal();
  };
  $('#cancel').onclick = () => dialog.close();
  submit(contactForm,data=>api('/api/contacts','POST',data),async result=>{
    model=await api('/api/contacts');
    selected=result.id;
    $('#reset').click();
    dialog.close();
  },contactForm.querySelector('.error'));
  function render() {
    const all=model.contacts;
    const groups={
      all,
      open:all.filter(c=>c.inquiries.length && !['Closed','Partner/Donor'].includes(c.status)),
      partners:all.filter(c=>['Partner','Donor'].includes(c.type)||c.status==='Partner/Donor'),
      overdue:all.filter(c=>c.overdue)
    };
    const labels={all:'Total contacts',open:'Open inquiries',partners:'Partners / donors',overdue:'Flagged follow-ups'};
    $('#stats').innerHTML=Object.entries(labels).map(([key,label])=>
      '<button data-view="'+key+'" class="'+(key==='overdue'?'flag':'')+'"><strong>'+groups[key].length+'</strong>'+label+'</button>'
    ).join('');
    document.querySelectorAll('[data-view]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.view===view));
    const query=$('#search').value.trim().toLowerCase();
    const visible=groups[view].filter(c=>
      (c.name.toLowerCase().includes(query)||c.email.includes(query)) &&
      Object.keys(fields).every(key=>!$('#'+key).value||$('#'+key).value===c[key])
    );
    const contact=visible.find(c=>c.id===selected)||visible[0];
    selected=contact?.id;
    $('#rows').innerHTML=visible.map(c=>'<tr class="'+(c.id===selected?'selected':'')+'"><td><button data-id="'+escapeHtml(c.id)+'">'+escapeHtml(c.name)+'</button></td><td>'+escapeHtml(c.type)+'</td><td>'+escapeHtml(c.pillar)+'</td><td><span class="chip">'+escapeHtml(c.status)+'</span>'+(c.overdue?'<span class="chip warn">Flagged</span>':'')+'</td><td>'+escapeHtml(c.owner)+'</td></tr>').join('');
    $('#rows').querySelectorAll('button').forEach(button=>button.onclick=()=>{
      selected=button.dataset.id;
      render();
      $('#detail h2')?.focus();
    });
    $('#count').textContent=visible.length+' of '+all.length+' contacts';
    $('#alerts').innerHTML=groups.overdue.length ? groups.overdue.map(c=>'<li>'+escapeHtml(c.name)+'</li>').join('') : '<li>No overdue follow-ups.</li>';
    renderDetail(contact);
  }
  function renderDetail(contact) {
    const detail=$('#detail');
    if (!contact) {
      detail.textContent='No contacts match these filters.';
      return;
    }
    const entries=(items,key)=>items.map(item=>'<div class="entry"><small>'+escapeHtml(new Date(item.date).toLocaleString())+'</small><div>'+escapeHtml(item[key])+'</div></div>').join('')||'<p>No entries yet.</p>';
    const people = contact.additionalContacts ?? [];
    const peopleList = people.map(person => '<div class="entry"><strong>'+escapeHtml(person.name)+'</strong>'+
      (person.position ? ' · '+escapeHtml(person.position) : '')+'<div>'+escapeHtml(person.email)+'</div></div>').join('')
      || '<p>No additional contacts yet.</p>';
    detail.innerHTML='<h2 tabindex="-1">'+escapeHtml(contact.name)+'</h2><p>'+escapeHtml(contact.email)+'</p>'+
      '<form id="assignment"><div class="detail-controls"><label>Owner<select name="owner">'+options(model.owners,contact.owner)+'</select></label><label>Status<select name="status">'+options(model.statuses,contact.status)+'</select></label><button class="primary">Save changes</button></div></form>'+
      '<details open><summary>Inquiries ('+contact.inquiries.length+')</summary>'+entries(contact.inquiries,'message')+'</details>'+
      '<details open><summary>Staff notes ('+contact.notes.length+')</summary>'+entries(contact.notes,'text')+
      '<form id="note-form"><label>New note<textarea name="note" required maxlength="1500" rows="2"></textarea></label><div><button>Add note</button></div></form></details>';
    detail.insertAdjacentHTML('beforeend','<details open><summary>Additional contacts ('+people.length+')</summary>'+peopleList+
      (editable ? '<form id="person-form"><div class="detail-controls"><label>Name<input name="personName" required maxlength="120"></label>'+
      '<label>Email<input name="personEmail" type="email" required maxlength="254"></label>'+
      '<label>Position (optional)<input name="personPosition" maxlength="100"></label><button>Add person</button></div></form>' : '')+'</details>');
    if (!editable) {
      for (const form of detail.querySelectorAll('form')) {
        for (const field of form.elements) field.disabled = true;
      }
      if (model.aiAccess) mountInquiryAi(detail, contact);
      return;
    }
    const update=data=>api('/api/contacts/'+contact.id,'PATCH',data);
    const refresh=async ()=>{
      model=await api('/api/contacts');
      render();
      feedback.textContent='Changes saved.';
    };
    submit($('#assignment'),update,refresh,feedback);
    submit($('#note-form'),update,refresh,feedback);
    submit($('#person-form'),update,refresh,feedback);
  }
  render();
}
