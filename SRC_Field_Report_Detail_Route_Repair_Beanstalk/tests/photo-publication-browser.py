from playwright.sync_api import sync_playwright
from pathlib import Path
root=Path(__file__).resolve().parent.parent
html=(root/'srca-admin 7/public/public-photos.html').read_text().replace('<script defer src="/admin/public-photos.js"></script>','')
js=(root/'srca-admin 7/public/public-photos.js').read_text()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'],headless=True)
    page=browser.new_page(viewport={'width':390,'height':844})
    page.set_content(html)
    # Supply deterministic image load/error events without a live storage server.
    page.evaluate("""() => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      Object.defineProperty(HTMLImageElement.prototype, 'src', {set(value) {
        if (value.includes('asset=')) {
          setTimeout(() => this.dispatchEvent(new Event(value.includes('asset=p3') ? 'error' : 'load')), 0);
        } else descriptor.set.call(this, value);
      }, get: descriptor.get});
    }""")
    page.evaluate('''() => {
      window.confirm=()=>true;
      const base={entry_ref:'report1',visit_date:'2026-12-03',review_status:'approved',current_photo:true,legacy_photo:false,work_public:true,eligible:true,has_consent:true,withdrawn:false,publication_status:'draft',consent_records:[]};
      window.photos=[{...base,asset_ref:'p1',work_ref:'a',work_type:'Project',work_name:'School'}, {...base,asset_ref:'p2',work_ref:'b',work_type:'Business',work_name:'Shop',no_people:true,has_consent:false}, {...base,asset_ref:'p3',work_ref:'a',work_type:'Project',work_name:'School',eligible:false,review_status:'pending'}];
      window.fetch=async (url,opt)=>{if(opt.method==='POST'){const q=JSON.parse(opt.body);const ph=window.photos.find(x=>x.asset_ref===q.assetRef);ph.publication_status=q.action==='publish'?'published':q.action==='withdraw'?'withdrawn':'draft';if(q.action==='withdraw'){ph.withdrawn=true;ph.eligible=false;}}return {ok:true,json:async()=>({photos:window.photos})}};
    }''')
    page.add_script_tag(content=js)
    page.wait_for_selector('.approval-card')
    assert page.locator('.approval-card').count()==3
    page.get_by_text('Photo preview unavailable. The private record is retained.').wait_for()
    assert page.locator('.photo-work-group').count()==2
    assert page.get_by_role('button',name='Approve for public website').count()==2
    page.locator('#photo-type').select_option('Business')
    assert page.locator('.approval-card').count()==1
    page.get_by_role('button',name='Approve for public website').click()
    page.get_by_role('button',name='Remove from public website').wait_for()
    page.get_by_role('button',name='Remove from public website').click()
    page.get_by_role('button',name='Approve for public website').wait_for()
    page.get_by_role('button',name='Record consent withdrawal').click()
    page.get_by_text('Consent withdrawn — cannot be published').wait_for()
    assert page.get_by_role('button',name='Approve for public website').count()==0
    page.locator('#photo-type').select_option('all')
    page.locator('#photo-filter').select_option('withdrawn')
    assert page.locator('.approval-card').count()==1
    print('PASS: isolated Chromium grouping, filters, publication, removal and permanent withdrawal (mock API)')
    browser.close()
