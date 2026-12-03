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
