'use strict';
const list=document.getElementById('photo-list');
const status=document.getElementById('photo-status');
async function request(url,options){const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);try{const res=await fetch(url,{credentials:'same-origin',signal:controller.signal,...options});const raw=await res.text();let data;try{data=JSON.parse(raw);}catch{throw Error('The server did not return photo data. Check the application logs.');}if(!res.ok)throw Error(data.error||'Photo request failed ('+res.status+').');return data;}finally{clearTimeout(timer);}}
function node(tag,text,className){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;}
async function load(){
 try {
  const data=await request('/api/admin/public-photos');list.replaceChildren();
  status.textContent=data.photos.length?`${data.photos.length} eligible photographs. Photos are not published automatically.`:'No photographs from currently approved reports are eligible yet.';
  for(const photo of data.photos){
   const card=node('article',undefined,'approval-card');
   const img=node('img');img.src=`/api/admin/field-review?entry=${encodeURIComponent(photo.entry_ref)}&version=${photo.version_no}&photo=${photo.photo_index}`;
   img.alt=photo.alt_text||'Field report photo awaiting publication review';img.loading='lazy';
   const heading=node('h3',photo.work_name);const details=node('p',`Visit: ${photo.visit_date||'Not recorded'}`);
   const published=photo.publication_status==='published';
   const label=node('p',published?'Published on public website':'Not published');
   const button=node('button',published?'Remove from public website':'Approve for public website');button.type='button';button.disabled=Boolean(data.readOnly);
   button.addEventListener('click',async()=>{
    button.disabled=true;status.textContent='Saving publication decision...';
    try {await request('/api/admin/public-photos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assetRef:photo.asset_ref,action:published?'unpublish':'publish'})});await load();}
    catch(error){status.textContent=error.message;button.disabled=false;}
   });
   card.append(img,heading,details,label,button);list.append(card);
  }
 }catch(error){status.textContent=error.name==='AbortError'?'Photo loading timed out. Please try again or check the server logs.':('Unable to load photos: '+error.message);}
}
load();
