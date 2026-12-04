from playwright.sync_api import sync_playwright
from pathlib import Path
import re
from PIL import Image
from io import BytesIO
root=Path(__file__).resolve().parents[1] / 'SRCA_Field_App/public'
html=re.sub(r'<script[^>]*src=.*?</script>','', (root/'index.html').read_text())
html=re.sub(r'<link[^>]*>','',html)
# Chromium's network navigation is restricted. Exercise the actual page and JS with
# an in-memory IndexedDB-compatible adapter and deterministic offline simulation.
mock='''
window._meta = new Map([['user',{email:'worker@example.org',staffRef:'STAFF-1',token:'mock',offlineUntil:Date.now()+864000000}],['projects',[{id:'P1',type:'Project',name:'Test project',pillar:'Basic needs'}]]]);
window._records = new Map();
window._online = false;
Object.defineProperty(navigator,'onLine',{get:()=>window._online});
Object.defineProperty(window,'indexedDB',{value:{open(){const req={};setTimeout(()=>{req.result={transaction(name,mode){const map=name==='meta'?window._meta:window._records;const tx={objectStore(){return {get(key){const r={result:structuredClone(map.get(key))};setTimeout(()=>tx.oncomplete?.(),0);return r;},put(value,key){map.set(key??value.id,structuredClone(value));const r={result:key??value.id};setTimeout(()=>tx.oncomplete?.(),0);return r;},getAll(){const r={result:structuredClone([...map.values()])};setTimeout(()=>tx.oncomplete?.(),0);return r;},delete(key){map.delete(key);setTimeout(()=>tx.oncomplete?.(),0);return {};}};}};return tx;}};req.onsuccess?.();},0);return req;}}});
Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(success){success({coords:{latitude:-9.4,longitude:160.1,accuracy:4}});}}});
if(!crypto.randomUUID) Object.defineProperty(crypto,'randomUUID',{value:()=> 'f0000000-0000-4000-8000-000000000001'});
window._requests=[];
window.fetch=async (url,options)=>{window._requests.push({url,options});if(url.endsWith('records'))return {ok:true,json:async()=>({status:'pending review'})};if(url.endsWith('record-status'))return {ok:true,json:async()=>[]};if(url.endsWith('my-reports'))return {ok:true,json:async()=>window._remote||[]};if(url.includes('report-detail?'))return {ok:true,json:async()=>window._detail};if(url.endsWith('report-edit'))return {ok:true,json:async()=>({version:2,conflict:false})};throw Error('Unexpected fetch: '+url);};
'''
import json
report = dict(id='f0000000-0000-4000-8000-000000000002',reportVersion=4,project='P1',projectName='Test project',pillar='Basic needs',date='2026-12-03',savedAt='2026-12-03T20:00:00Z',type='Project visit',gps={'latitude':-9.4,'longitude':160.1},fieldWorkers=2,people=0,employees=0,hours=0,revenue=0,note='Original note',category='Education Support',details={'support':['Books or supplies'],'school':'Example school','term':'2026','students':15,'items':[{'item':'Books','quantity':12,'unit':''}]},photos=[])
local={'id':report['id'],'owner':'worker@example.org','staffRef':'STAFF-1','payload':report,'status':'waiting to sync'}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':390,'height':844})
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(html);page.add_style_tag(content=(root/'style.css').read_text());page.add_script_tag(content=mock)
 page.evaluate('(r)=>window._records.set(r.id,r)',local)
 for name in ['report-fields.js','photo-consent.js','report-editor.js','app.js']:page.add_script_tag(content=(root/name).read_text())
 page.locator('[data-page=records]').click()
 page.get_by_role('button',name='View report').click();assert 'Original note' in page.locator('main').inner_text()
 page.get_by_role('button',name='Edit report',exact=True).click()
 page.get_by_label('Visit notes').fill('Offline correction')
 page.get_by_role('button',name='Save correction').click();page.get_by_role('heading',name='My records').wait_for()
 assert page.evaluate('[...window._records.values()][0].payload.note')=='Offline correction'
 assert page.evaluate('window._records.size')==1
 assert page.evaluate('window._requests.length')==0
 page.get_by_role('button',name='View report').click();page.get_by_role('button',name='Edit draft photos and consent').click()
 assert page.locator('[name=note]').input_value()=='Offline correction'
 assert page.locator('[data-row="0"][data-col=item]').input_value()=='Books'
 page.locator('[name=note]').fill('Edited full draft');page.locator('#save').click();page.get_by_role('heading',name='My records').wait_for()
 assert page.evaluate('[...window._records.values()][0].payload.note')=='Edited full draft'
 page.evaluate('window._online=true');page.get_by_role('button',name='Sync now').click();page.wait_for_function('[...window._records.values()][0].status==="sent"')
 assert page.evaluate('JSON.parse(window._requests.find(x=>x.url.endsWith("/records")).options.body).note')=='Edited full draft'
 # Simulate the same synced report returned by the owner-scoped server API.
 detail={'entryRef':'FR-'+report['id'],'id':report['id'],'project':'Test project','recordedBy':'STAFF-1','currentVersion':1,'reviewNo':2,'status':'approved','syncStatus':'synced','payload':report,'history':[{'version':1,'author':'STAFF-1','submittedAt':'2026-12-03','payload':report}],'reviews':[{'review_status':'approved'}],'conflicts':[],'stories':[]}
 page.evaluate('(d)=>{window._detail=d;window._remote=[{id:d.id,project:d.project,visit_date:d.payload.date,review_status:d.status,sync_status:d.syncStatus}]}',detail)
 page.wait_for_function('!busy');page.locator('[data-page=records]').click();page.get_by_role('button',name='View report').click();page.get_by_role('button',name='Edit report',exact=True).click();page.get_by_label('Visit notes').fill('Synced correction');page.evaluate('window._online=false');page.get_by_role('button',name='Save correction').click();page.get_by_role('heading',name='My records').wait_for()
 assert page.evaluate('[...window._records.values()][0].editPending.changes.note')=='Synced correction'
 assert page.evaluate('[...window._records.values()][0].editPending.baseVersion')==1
 page.evaluate('window._online=true');page.get_by_role('button',name='Sync now').click();page.wait_for_function('[...window._records.values()][0].status==="sent"')
 assert page.evaluate('JSON.parse(window._requests.find(x=>x.url.endsWith("report-edit")).options.body).changes.note')=='Synced correction'
 assert not errors,errors
 print('Chromium field UI: offline view/edit, full draft editing, same ID, synced correction queue, reconnect: PASS')
 admin=Path(__file__).resolve().parents[1] / 'srca-admin 7/public';page=b.new_page(viewport={'width':1000,'height':800});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(re.sub(r'<script[^>]*src=.*?</script>','',(admin/'field-review.html').read_text()));page.add_style_tag(content=(admin/'style.css').read_text())
 detail['status']='pending';page.evaluate('(d)=>{window._detail=d;window._sent=[];window.fetch=async(url,opt)=>{if(opt?.method==="POST"){window._sent.push(JSON.parse(opt.body));return {ok:true,json:async()=>({status:"approved"})};}return {ok:true,json:async()=>url.includes("?entry=")?d:[{entry_ref:d.entryRef,project:d.project,visit_date:d.payload.date,review_status:d.status,sync_status:d.syncStatus}]};};window.confirm=()=>true;if(!crypto.randomUUID)Object.defineProperty(crypto,"randomUUID",{value:()=>"f0000000-0000-4000-8000-000000000003"});}',detail)
 for f in ['report-fields.js','report-editor.js']:page.add_script_tag(content=(root/f).read_text())
 page.add_script_tag(content=(admin/'field-review.js').read_text());page.get_by_role('button',name='View report').click();assert 'Original note' in page.locator('#reports').inner_text();page.get_by_role('button',name='Edit report',exact=True).click();page.get_by_label('Visit notes').fill('Admin corrected');page.get_by_role('button',name='Save correction').click();page.get_by_role('button',name='Approve this version').wait_for();assert page.evaluate('window._sent[0].changes.note')=='Admin corrected';page.get_by_role('button',name='Approve this version').click();page.get_by_role('button',name='View report').wait_for();assert page.evaluate('window._sent[1].currentVersion')==1;assert not errors,errors
 print('Chromium admin UI: list, details, edit form, version-specific approval: PASS')
 b.close()
