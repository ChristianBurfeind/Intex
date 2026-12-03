const main=document.querySelector('#main'),nav=document.querySelector('#nav');let user,projects=[],page='home',busy=false,gps=null,photos=[];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dbp=new Promise((resolve,reject)=>{const r=indexedDB.open('src-field-v02',1);r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('records',{keyPath:'id'})};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
async function store(name,method,...args){const db=await dbp;return new Promise((resolve,reject)=>{const tx=db.transaction(name,['put','delete'].includes(method)?'readwrite':'readonly'),r=tx.objectStore(name)[method](...args);tx.oncomplete=()=>resolve(r.result);tx.onabort=tx.onerror=()=>reject(tx.error)})}
const meta=(k)=>store('meta','get',k),set=(k,v)=>store('meta','put',v,k),all=()=>store('records','getAll');
async function api(path,body){const r=await fetch('./api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(user?.token||'')},body:body?JSON.stringify(body):undefined});if(!r.ok){const e=new Error(r.status===401?'Sign in online to renew access':`Server response ${r.status}`);e.status=r.status;if(r.status===409)e.conflict=await r.json();throw e}return r.json()}
const reviewStatuses = new Map();
async function refreshReviewStatuses() {
  const staffRef = user.staffRef;
  const sent = (await all()).filter(record => record.owner === user.email && record.status === 'sent');
  for (let offset = 0; offset < sent.length; offset += 100) {
    const ids = sent.slice(offset, offset + 100).map(record => record.id);
    const statuses = await api('record-status', {ids});
    if (user?.staffRef !== staffRef) return;
    for (const {id,status} of statuses) reviewStatuses.set(id,status);
  }
}
function recordLabel(record) {
  if (record.status !== 'sent') return record.status;
  const review = reviewStatuses.get(record.id);
  if (review === 'approved') return 'Approved';
  if (review === 'rejected') return 'Rejected';
  return 'Sent for review';
}
function connection(){const el=document.querySelector('#connection');el.className=navigator.onLine?'':'offline';el.textContent=navigator.onLine?'Online • records save on this phone first':'Offline • records save on this phone'}
async function acceptSignIn(next){const pending=(await all()).filter(r=>r.status!=='sent');if(pending.some(r=>r.owner!==next.email && (!r.staffRef||r.staffRef!==next.staffRef)))throw Error('Pending records belong to another worker. Use Recover pending records to back them up before switching accounts.');for(const r of pending){if(r.staffRef===next.staffRef&&r.owner!==next.email){r.owner=next.email;await store('records','put',r)}}user=next;await set('user',user);await set('renewRequired',false);try{projects=await api('projects');await set('projects',projects)}catch(e){projects=await meta('projects')||[];}await show('home');sync()}
async function login(){
  page='login';
  nav.hidden=true;
  main.innerHTML='<img class="brand" src="./full.svg" alt="Solomon Rise & Care Association"><h1>Staff sign in</h1><form id="login"><p id="message" role="alert">Checking sign-in availability…</p></form><button id="recover" class="wide secondary">Recover pending records</button>';
  document.querySelector('#recover').onclick=recovery;
  const form=document.querySelector('#login');
  const mode=navigator.onLine ? await api('sign-in-mode').catch(()=>null) : null;
  if(!form.isConnected)return;
  if(!mode){
    form.querySelector('#message').textContent='Connect to the server to sign in.';
    return;
  }
  if(mode.cognito){
    form.innerHTML='<button class="wide">Sign in with Cognito</button><p id="message" role="alert"></p>';
    form.onsubmit=event=>{event.preventDefault();location.assign('/auth/login?app=field')};
    return;
  }
  form.innerHTML="<label for=\"email\">Email</label><input id=\"email\" type=\"email\" required autocomplete=\"username\"><label for=\"password\">Password</label><input id=\"password\" type=\"password\" required autocomplete=\"current-password\"><button class=\"wide\">Sign in</button><p id=\"message\" role=\"alert\"></p>";
  document.querySelector("#email").value=user?.email||"";document.querySelector('#login').onsubmit=async e=>{e.preventDefault();try{const next=await api('login',{email:document.querySelector('#email').value,password:document.querySelector('#password').value});await acceptSignIn(next)}catch(e){document.querySelector('#message').textContent=e.message}}
}
async function signOut(){
  const message=document.querySelector('#msg');
  if(busy || !navigator.onLine){
    message.textContent=busy ? 'Wait for sync to finish.' : 'Connect to the internet to sign out.';
    return;
  }
  try{
    const mode=await api('sign-in-mode');
    let redirectTo;
    if(mode.cognito){
      const response=await fetch('/api/auth/logout',{method:'POST'});
      if(!response.ok){
        const detail=await response.json().catch(()=>null);
        throw Error(detail?.error || `Cognito sign-out request failed (${response.status}).`);
      }
      ({redirectTo}=await response.json());
    }
    await api('sign-out',{});
    await set('user',null);
    await set('projects',[]);
    user=null;
    projects=[];
    reviewStatuses.clear();
    if(redirectTo)location.assign(redirectTo);
    else await login();
  }catch(error){message.textContent=error.message}
}
async function show(p){if(!user||user.offlineUntil<Date.now())return login();page=p;nav.hidden=false;nav.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.page===p));const rows=(await all()).filter(r=>r.owner===user.email),pending=rows.filter(r=>r.status!=='sent');const warning=(await meta('renewRequired')||user.offlineUntil-Date.now()<30*86400000)?'<article>Offline access expires soon. Renew your sign in while online.</article>':'';if(p==='home'){
  main.innerHTML=warning+`<h1>New report</h1><p>What would you like to record?</p>
    <span class="tag">${pending.length} / 10 waiting to sync</span>
    <div class="entry-choices">
      <button class="project entry-choice" data-kind="Project">Enter project report</button>
      <button class="project entry-choice" data-kind="Business">Enter business report</button>
    </div>
    <h2>Projects</h2>
    <div class="work-list">${projects.filter(item=>item.type==='Project').map(item=>`<button class="project" data-work="${esc(item.id)}" data-kind="Project">${esc(item.name)} →</button>`).join('') || '<p>No projects available. Connect to refresh the list.</p>'}</div>
    <h2>Businesses</h2>
    <div class="work-list">${projects.filter(item=>item.type==='Business').map(item=>`<button class="project" data-work="${esc(item.id)}" data-kind="Business">${esc(item.name)} →</button>`).join('') || '<p>No businesses available. Connect to refresh the list.</p>'}</div>`;
  main.querySelectorAll('[data-kind]').forEach(button=>{
    button.disabled=pending.length>=10;
    button.onclick=()=>record(button.dataset.kind,button.dataset.work);
  });
}else if(p==='records'||p==='sync'){main.innerHTML=warning+`<h1>${p==='sync'?'Sync center':'My records'}</h1><p>${pending.length} of 10 queue spaces used.</p><button id="sync" class="wide gold">Sync now</button><p id="syncmsg" role="status"></p>`+rows.slice().reverse().map(r=>`<article><strong>${esc(r.payload.projectName)}</strong><p>${esc(r.payload.date)} · ${r.payload.people} people served</p><span class="tag">${esc(recordLabel(r))}</span>${r.status==='conflict'?`<button class="wide secondary" data-conflict="${r.id}">Compare versions</button>`:''}</article>`).join('');document.querySelector('#sync').onclick=()=>sync(true);main.querySelectorAll('[data-conflict]').forEach(b=>b.onclick=()=>compare(rows.find(r=>r.id===b.dataset.conflict)));}else{main.innerHTML=warning+`<div class="settings">
  <h1>Settings</h1>
  <dl class="settings-account">
    <div><dt>Signed in as</dt><dd>${esc(user.email)}</dd></div>
    <div><dt>Offline access expires</dt><dd><time datetime="${new Date(user.offlineUntil).toISOString()}">${new Intl.DateTimeFormat(undefined,{dateStyle:'long'}).format(user.offlineUntil)}</time></dd></div>
  </dl>
  <button id="renew" class="wide">Renew sign-in</button>
  <section class="settings-device" aria-labelledby="device-settings">
    <h2 id="device-settings">On this device</h2>
    <button id="recover" class="wide secondary">Recover pending records</button>
    <button id="signout" class="wide secondary">Sign out</button>
    <button id="persist" class="wide secondary">Request durable storage</button>
    <p id="msg" role="status"></p>
  </section>
</div>`;document.querySelector('#renew').onclick=login;document.querySelector('#signout').onclick=signOut;document.querySelector('#recover').onclick=recovery;document.querySelector('#persist').onclick=async()=>document.querySelector('#msg').textContent=await navigator.storage?.persist?.()?'Durable storage granted':'Storage protection not granted';}}
function record(kind, selectedId) {
 const choices = projects.filter(item => item.type === kind);
 const label = kind === 'Business' ? 'business' : 'project';
 let project = null;
 const picker = `<label>Choose a ${label}<select name="workItem" required>
       <option value="">Select a ${label}</option>
       ${choices.map(item => `<option value="${esc(item.id)}" ${item.id===selectedId?'selected':''}>${esc(item.name)}</option>`).join('')}
     </select></label>`;
 if (!choices.length) {
   main.innerHTML = `<h1>Enter ${label} report</h1><p>No matching entries are available in your saved list.</p>
     <button id="work-back" class="secondary">Back</button>`;
   main.querySelector('#work-back').onclick = () => show('home');
   return;
 }
 page='record';gps=null;photos=[];main.innerHTML=`<button id="back" class="secondary">← Projects</button><h1>Enter ${label} report</h1><form id="entry">${picker}<label>Visit date<input name="date" type="date" required value="${new Date().toLocaleDateString('en-CA')}"></label><label>Entry type<select name="type">${(kind==='Business'?['Business report','Business Activity']:['Project visit','Business report']).map(x=>`<option>${x}</option>`).join('')}</select></label>${kind!=='Business'?'<label>Number of SR&amp;C staff / field workers present<input name="fieldWorkers" type="number" min="0" max="2147483647" step="1" required placeholder="Enter number"></label>':''}<div id="reportFields"></div><fieldset id="metrics"><legend>Business metrics</legend><label>People served<input name="people" type="number" min="0" step="1" value="0" required></label><div class="grid"><label>Employees<input name="employees" type="number" min="0" step="1" value="0" required></label><label>Hours worked<input name="hours" type="number" min="0" step="0.01" value="0" required></label></div><label>Monthly revenue (SBD)<input name="revenue" type="number" min="0" step="0.01" value="0" required></label><label>Reporting month<input name="month" type="month" required></label></fieldset><fieldset><legend>Location (required)</legend><p>Are you on site now?</p><button type="button" id="loc">Yes — capture GPS</button> <button type="button" class="secondary" id="later">Not yet</button><p id="gps" role="status">Capture your location before leaving the site.</p></fieldset><fieldset><legend>Photos and consent (optional)</legend><p class="muted">Up to 5 photos. Each needs its own consent record.</p><label>Take a photo<input id="camera" type="file" accept="image/*" capture="environment"></label><label>Choose a photo<input id="files" type="file" accept="image/*"></label><div id="photos"></div></fieldset><label>Visit note<textarea name="note" maxlength="500" rows="3" placeholder="Short summary (500 characters max)"></textarea></label><button id="save" class="wide gold">Save record on this phone</button><p id="err" role="alert" class="error"></p></form>`;const details=setupReportFields();document.querySelector('#back').onclick=()=>{if(confirm('Discard this unsaved visit?'))show('home')};document.querySelector('#loc').onclick=()=>{document.querySelector('#gps').textContent='Getting location…';navigator.geolocation.getCurrentPosition(p=>{gps={latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,capturedAt:new Date().toISOString()};document.querySelector('#gps').textContent=`Location captured (${Math.round(gps.accuracy)} m accuracy)`},e=>document.querySelector('#gps').textContent=e.message,{enableHighAccuracy:true,timeout:30000,maximumAge:0})};document.querySelector('#later').onclick=()=>document.querySelector('#gps').textContent='Capture GPS when you arrive, before saving.';for(const id of ['camera','files'])document.querySelector('#'+id).onchange=async e=>{const f=e.target.files[0];if(!f)return;if(photos.length>=5)return alert('Maximum 5 photos');try{photos.push({data:await compress(f),consent:'',confirmed:false});renderPhotos()}catch(e){alert(e.message)}e.target.value=''};document.querySelector('#entry').onsubmit=async e=>{e.preventDefault();const err=document.querySelector('#err'),btn=document.querySelector('#save');btn.disabled=true;try{if(!gps)throw Error('Capture GPS before saving.');if(photos.some(p=>!p.consent.trim()||!p.confirmed))throw Error('Record consent for every photo.');if((await all()).filter(r=>r.status!=='sent').length>=10)throw Error('Queue full. Sync before adding another record.');const {workItem,...f}=Object.fromEntries(new FormData(e.target));
project=choices.find(item=>item.id===workItem);
if(!project)throw Error('Choose a '+label+' before saving.');
const id=crypto.randomUUID(),payload={...f,id,savedAt:new Date().toISOString(),project:project.id,projectName:project.name,pillar:project.pillar,gps,photos:photos.map(p=>({...p,consentAt:new Date().toISOString()}))};for(const k of ['people','employees','hours','revenue'])payload[k]=Number(f[k]||0);if(f.type==='Project visit'){Object.assign(payload,details());if(!ReportFields.validate(payload.category,payload.details))throw Error('Complete the project report fields.');payload.people=payload.details.people??0;}if(kind!=='Business'){payload.fieldWorkers=Number(f.fieldWorkers);if(!Number.isSafeInteger(payload.fieldWorkers)||payload.fieldWorkers<0||payload.fieldWorkers>2147483647)throw Error('Enter a valid field worker count.');}payload.reportVersion=ReportFields.currentVersion;await store('records','put',{id,owner:user.email,staffRef:user.staffRef,payload,status:'waiting to sync'});await show('records');sync()}catch(e){err.textContent=e.message;btn.disabled=false}}}
async function compress(file){const img=await createImageBitmap(file),c=document.createElement('canvas'),scale=Math.min(1,1280/Math.max(img.width,img.height));c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));c.getContext('2d').drawImage(img,0,0,c.width,c.height);img.close();let q=.8,data=c.toDataURL('image/jpeg',q);while(data.length>500000&&q>.2){q-=.1;data=c.toDataURL('image/jpeg',q)}if(data.length>600000)throw Error('Photo too large after compression');return data}
function renderPhotos(){const el=document.querySelector('#photos');el.innerHTML=photos.map((p,i)=>`<article class="photo"><img src="${p.data}" alt="Visit photo ${i+1}"><label>Consenting individuals — typed names, one per line<textarea data-name="${i}" maxlength="1000">${esc(p.consent)}</textarea></label><label><input type="checkbox" data-confirm="${i}" ${p.confirmed?'checked':''}> Each named person agrees to this photo being stored and shared for SR&C reporting (draft wording).</label><button type="button" class="secondary" data-remove="${i}">Remove photo</button></article>`).join('');el.querySelectorAll('[data-name]').forEach(x=>x.oninput=()=>photos[x.dataset.name].consent=x.value);el.querySelectorAll('[data-confirm]').forEach(x=>x.onchange=()=>photos[x.dataset.confirm].confirmed=x.checked);el.querySelectorAll('[data-remove]').forEach(x=>x.onclick=()=>{photos.splice(x.dataset.remove,1);renderPhotos()})}
async function sync(manual=false){if(busy||!user||!navigator.onLine||page==='login'||page==='recovery'||user.offlineUntil<Date.now())return;busy=true;let msg='All queued records sent.';try{for(const r of (await all()).filter(r=>r.owner===user.email&&r.status==='waiting to sync')){try{await api('records',r.payload);r.status='sent';r.payload.photos=[];await store('records','put',r)}catch(e){if(e.status===409){r.status='conflict';r.conflict=e.conflict;await store('records','put',r);msg='A conflict needs review.';continue}throw e}}await refreshReviewStatuses()}catch(e){msg=e.message;if(e.status===401){await set('renewRequired',true);}}finally{busy=false;if(['records','sync'].includes(page)&&!nav.hidden){await show(page);document.querySelector('#syncmsg').textContent=msg}}}
function compare(r){main.innerHTML=`<h1>Compare versions</h1><p>Both versions are preserved for admin review. Do not create a duplicate record.</p><h2>Server version</h2><pre style="white-space:pre-wrap">${esc(JSON.stringify({...r.conflict.existing,photos:undefined},null,2))}</pre><h2>Your version</h2><pre style="white-space:pre-wrap">${esc(JSON.stringify({...r.payload,photos:undefined},null,2))}</pre><button id="backsync">Back to queue</button>`;document.querySelector('#backsync').onclick=()=>show('sync')}
nav.onclick=e=>{const b=e.target.closest('[data-page]');if(b&& (page!=='record'||confirm('Discard unsaved visit?')))show(b.dataset.page)};window.addEventListener('online',()=>{connection();sync()});window.addEventListener('offline',connection);document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});setInterval(()=>sync(),60000);(async()=>{connection();if('serviceWorker'in navigator)await navigator.serviceWorker.register('./sw.js').catch(console.error);user=await meta('user');projects=await meta('projects')||[];if(new URLSearchParams(location.search).has('signed-in')){history.replaceState(null,'',location.pathname);try{await acceptSignIn(await api('staff-session',{}));return}catch(error){await login();document.querySelector('#message').textContent=error.message;return}}if(user&&user.offlineUntil>Date.now()){await show('home');if(navigator.onLine){try{projects=await api('projects');await set('projects',projects);if(page==='home')show('home')}catch{}sync()}}else login()})().catch(e=>main.textContent='Unable to open local storage: '+e.message);

async function recovery(){
 if(busy){alert('Wait for synchronization to finish.');return;}page='recovery';nav.hidden=true;
 const rows=(await all()).filter(r=>r.status!=='sent');
 main.innerHTML=`<h1>Recover pending records</h1><p>${rows.length} unsent records on this device. Records cannot be transferred to another staff account. Create an encrypted backup for your administrator before discarding anything.</p><p>Backup includes private photos and consent. Keep the password separate from the file.</p><label>Backup password<input id="backupPass" type="password" minlength="12" autocomplete="new-password"></label><button id="backup" class="wide" ${rows.length?'':'disabled'}>Export encrypted backup</button><p id="recoveryMsg" role="status"></p><label>Type DISCARD to permanently remove unsent records from this device<input id="discardConfirm" autocomplete="off"></label><button id="discard" class="wide secondary" disabled>Discard pending records</button><button id="returnLogin" class="wide secondary">Back to sign in</button>`;
 const msg=document.querySelector('#recoveryMsg'),discard=document.querySelector('#discard');let exported=false;
 document.querySelector('#returnLogin').onclick=login;
 document.querySelector('#backup').onclick=async()=>{try{const password=document.querySelector('#backupPass').value;if(password.length<12)throw Error('Use at least 12 characters.');const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),enc=new TextEncoder();const material=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt']);const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(JSON.stringify({version:1,records:rows})));const blob=new Blob([enc.encode('SRCA1'),salt,iv,ciphertext],{type:'application/octet-stream'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='srca-recovery-'+Date.now()+'.srcabackup';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);exported=true;discard.disabled=false;msg.textContent='Backup download requested. Verify the file is saved before discarding.';}catch(e){msg.textContent=e.message}};
 discard.onclick=async()=>{if(!exported||document.querySelector('#discardConfirm').value!=='DISCARD'||!confirm('Permanently delete these unsent records? Verify your backup first.'))return;try{for(const r of rows)await store('records','delete',r.id);await set('user',null);await set('projects',[]);user=null;projects=[];login()}catch(e){msg.textContent=e.message}};
}
function setupReportFields(){
 const form=document.querySelector('#entry'),type=form.elements.type,host=document.querySelector('#reportFields'),metrics=document.querySelector('#metrics');let category='',data={};
 function render(){const visit=type.value==='Project visit';metrics.hidden=metrics.disabled=visit;host.hidden=!visit;if(!visit){host.innerHTML='';return}host.innerHTML=`<label>Report category<select id="category" required><option value="">Choose report category</option>${ReportFields.categories.map(c=>`<option ${c===category?'selected':''}>${esc(c)}</option>`).join('')}</select></label><div id="specific"></div>`;host.querySelector('#category').onchange=e=>{category=e.target.value;data={};specific()};specific()}
 function specific(){const el=host.querySelector('#specific');el.innerHTML=ReportFields.fields(category,data).map(f=>{const v=data[f.key];if(f.items){const rows=v||[{item:'',quantity:'',unit:''}];data[f.key]=rows;return `<fieldset><legend>${f.label}</legend>${rows.map((r,i)=>`<div>${['item','quantity','unit'].map(k=>`<label>${k}<input required data-row="${i}" data-col="${k}" ${k==='quantity'?'type="number" min="1" max="2147483647" step="1"':'maxlength="200"'} value="${esc(r[k])}"></label>`).join('')}<button type="button" data-del="${i}" class="secondary">Remove item</button></div>`).join('')}<button type="button" id="addItem">Add item</button></fieldset>`}if(f.multi)return `<fieldset><legend>${f.label}</legend>${f.options.map(o=>`<label><input type="checkbox" data-key="${f.key}" value="${esc(o)}" ${(v||[]).includes(o)?'checked':''}> ${esc(o)}</label>`).join('')}</fieldset>`;return `<label>${f.label}${f.options?`<select required data-key="${f.key}"><option value="">Choose</option>${f.options.map(o=>`<option ${v===o?'selected':''}>${esc(o)}</option>`).join('')}</select>`:`<input ${f.optional?"":"required"} data-key="${f.key}" ${f.number?'type="number" min="0" max="2147483647" step="1"':`maxlength="${f.max||200}"`} value="${esc(v??'')}">`}</label>`}).join('');el.querySelectorAll('[data-key]').forEach(x=>{const update=()=>{const k=x.dataset.key;data[k]=x.type==='checkbox'?[...el.querySelectorAll(`[data-key="${k}"]:checked`)].map(y=>y.value):x.type==='number'? (x.value===''?'':Number(x.value)):x.value;if(x.tagName==='SELECT'||x.type==='checkbox'){const allowed=ReportFields.fields(category,data).map(f=>f.key);data=Object.fromEntries(Object.entries(data).filter(([k])=>allowed.includes(k)));specific();if(x.type==='checkbox'){const replacement=[...el.querySelectorAll('[data-key]')].find(y=>y.dataset.key===k&&y.value===x.value);replacement?.focus()}}};x.oninput=update});el.querySelectorAll('[data-row]').forEach(x=>x.oninput=()=>data.items[x.dataset.row][x.dataset.col]=x.dataset.col==='quantity'?(x.value===''?'':Number(x.value)):x.value);el.querySelectorAll('[data-del]').forEach(x=>x.onclick=()=>{data.items.splice(Number(x.dataset.del),1);specific()});const add=el.querySelector('#addItem');if(add)add.onclick=()=>{if(data.items.length<30){data.items.push({item:'',quantity:'',unit:''});specific()}}}
 type.onchange=render;render();return ()=>({category,details:Object.fromEntries(ReportFields.fields(category,data).map(f=>[f.key,data[f.key]]))});
}
