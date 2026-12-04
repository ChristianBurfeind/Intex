// Manage the shared Aurora project/business catalog (with local demo fallback).
const form=document.querySelector('#listing-form');
const fields=form.querySelector('fieldset');
const feedback=document.querySelector('#listing-feedback');
const list=document.querySelector('#listings');
const endpoint='/api/admin/listings';
let records=[];
function updateFields(){
  const business=form.elements.kind.value==='businesses';
  for(const [id,show] of [['business-fields',business],['project-fields',!business]]){
    const group=document.getElementById(id);group.hidden=!show;group.disabled=!show;
  }
  document.querySelector('#description-label').textContent=business?'What the business does':'Project overview';
}
form.elements.kind.addEventListener('change',updateFields);
// Send catalog requests to the staff endpoint for project and business management.
async function request(path,method='GET',data){
  const response=await fetch(path,{method,headers:{'Content-Type':'application/json'},...(data!==undefined?{body:JSON.stringify(data)}:{})});
  if(response.status===401){location.assign('/staff-login');throw Error('Please sign in again.');}
  const result=await response.json();if(!response.ok)throw Error(result.error||'Request failed');return result;
}
function beginEdit(entry){
  form.elements.recordId.value=entry.id;
  form.elements.kind.value=entry.kind;
  form.elements.kind.disabled=true;
  form.elements.name.value=entry.name||'';
  form.elements.location.value=entry.location||'';
  form.elements.pillar.value=entry.pillar||'';
  form.elements.description.value=entry.description||'';
  form.elements.startDate.value=entry.startDate?String(entry.startDate).slice(0,10):'';
  form.elements.progress.value=entry.progress||'';
  updateFields();
  document.getElementById('form-heading').textContent='Edit '+entry.name;
  document.getElementById('cancel-edit').hidden=false;
  form.scrollIntoView({behavior:'smooth',block:'start'});
}
function resetForm(){form.reset();form.elements.recordId.value='';form.elements.kind.disabled=false;updateFields();document.getElementById('form-heading').textContent='Add a Project or Business';document.getElementById('cancel-edit').hidden=true;}
document.getElementById('cancel-edit').addEventListener('click',resetForm);
async function action(entry,kind){
  const question=kind==='archive'?'Archive this record? It will disappear from public pages and new field reports, but existing reports will be preserved.':null;
  if(question&&!confirm(question))return;
  try{await request(endpoint+'/'+encodeURIComponent(entry.id)+'/'+kind,'POST');await load();feedback.textContent=entry.name+': '+kind+' completed.';}
  catch(error){feedback.textContent=error.message;}
}
async function load(){
  const {entries,role,pillars}=await request(endpoint);records=entries;
  const editable=role!=='viewer';fields.disabled=!editable;
  form.elements.pillar.replaceChildren(...pillars.map(p=>new Option(typeof p==='string'?p:p.name,typeof p==='string'?p:p.code)));
  list.replaceChildren();if(!entries.length)list.textContent='No projects or businesses yet.';
  if(!editable)feedback.textContent='Viewer access is read-only.';
  for(const entry of entries){
    const row=document.createElement('div');row.className='entry';
    const name=document.createElement('strong');name.textContent=entry.name;
    const summary=document.createElement('p');summary.textContent=[entry.kind==='businesses'?'Business':'Project',entry.location,entry.pillar,entry.status|| (entry.publishedAt?'Published':'Draft')].filter(Boolean).join(' · ');
    const description=document.createElement('p');description.textContent=entry.description||'';
    row.append(name,summary,description);
    if(editable){
      const buttons=document.createElement('div');buttons.style.display='flex';buttons.style.flexWrap='wrap';buttons.style.gap='0.5rem';
      function addButton(text,handler){const b=document.createElement('button');b.type='button';b.textContent=text;b.addEventListener('click',handler);buttons.append(b);}
      addButton('Edit',()=>beginEdit(entry));
      if(entry.status==='archived')addButton('Restore',()=>action(entry,'restore'));
      else {if(entry.status==='draft'||(!entry.status&&!entry.publishedAt))addButton('Publish',()=>action(entry,'publish'));addButton('Archive',()=>action(entry,'archive'));}
      row.append(buttons);
    }
    list.append(row);
  }
}
form.addEventListener('submit',async event=>{
  event.preventDefault();const id=form.elements.recordId.value;
  const data=Object.fromEntries(new FormData(form));
  data.kind=form.elements.kind.value;delete data.recordId;
  data.photoConsent=form.elements.photoConsent.checked;
  data.storyConsent=form.elements.storyConsent.checked;
  fields.disabled=true;
  try{await request(id?endpoint+'/'+encodeURIComponent(id)+'/edit':endpoint,id?'PUT':'POST',data);resetForm();await load();feedback.textContent=id?'Changes saved.':'Draft created. Publish when ready.';}
  catch(error){feedback.textContent=error.message;fields.disabled=false;}
});
load().catch(error=>feedback.textContent=error.message);
