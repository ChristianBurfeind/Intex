# Exercise actual report UI against a controlled API, without production data.
from pathlib import Path
from playwright.sync_api import sync_playwright
root = Path(__file__).resolve().parent.parent
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    page = browser.new_page(viewport={'width':390,'height':844})
    page.set_content('<p id="review-status"></p><div id="reports"></div>')
    for name in ['report-fields.js','report-editor.js']:
        page.add_script_tag(content=(root/'SRCA_Field_App/public'/name).read_text())
    page.evaluate('''() => {
      const rows = [
        {entry_ref:'a',project:'School',work_type:'Project',category:ReportFields.categories[0],review_status:'pending',sync_status:'synced'},
        {entry_ref:'b',project:'Shop',work_type:'Business',category:ReportFields.categories[1],review_status:'approved',sync_status:'synced'},
        {entry_ref:'c',project:'Water',work_type:'Project',category:ReportFields.categories[2],review_status:'rejected',sync_status:'synced'}];
      window.confirm=()=>true;
      window.fetch=async (url,options)=>{
        if(options.method==='POST'){rows[0].review_status=JSON.parse(options.body).decision;return {ok:true,json:async()=>({})};}
        return {ok:true,json:async()=>url.includes('?entry=')?{project:'School',status:rows[0].review_status,syncStatus:'synced',currentVersion:1,reviewNo:1,recordedBy:'Staff',legacy:{},history:[],conflicts:[],reviews:[]}:rows};
      };
    }''')
    page.add_script_tag(content=(root/'srca-admin 7/public/field-review.js').read_text())
    page.wait_for_selector('.review-report')
    assert page.locator('.report-group h3').all_text_contents()==['Awaiting approval (1)','Accepted reports (1)','Rejected reports (1)']
    page.get_by_label('Report type').select_option('Project')
    assert page.locator('.review-report').count()==2
    page.get_by_label('Category').select_option('Education Support')
    page.get_by_label('Approval status').select_option('pending')
    assert page.locator('.review-report').count()==1
    page.get_by_role('button',name='View report').click()
    assert page.get_by_role('button',name='Approve this version').count()==2
    page.get_by_role('button',name='Approve this version').last.click()
    page.get_by_text('No reports match these filters.').wait_for()
    page.get_by_label('Approval status').select_option('approved')
    assert page.locator('.review-report').count()==1
    print('PASS: report grouping, combined filters, duplicate approval controls, retained filters and approval transition')
    browser.close()
