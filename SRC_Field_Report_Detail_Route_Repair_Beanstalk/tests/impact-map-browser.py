"""Render the actual map templates with test data and exercise the browser UI.
Uses a minimal EJS-compatible test renderer and a simulated Leaflet layer.
No network, real database, or AWS services are involved.
"""
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
site = root / 'SRCA-public site'
renderer = r'''
const fs = require('fs');
const path = require('path');
const root = process.argv[1];
const snapshot = process.argv[2];
const count = Number(process.argv[3]);
const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c]);
const items = Array.from({length:count}, (_,i) => ({
    name:'Test location '+(i+1), work_ref:'ref-'+i, location_label:'Test province',
    lat:-9, lon:160, business_ref:i>=20?'business':null,
    report_categories:i<12?['Education Support']:i<20?['Humanitarian Assistance']:[]
}));
function render(file, locals) {
    const src = fs.readFileSync(file, 'utf8');
    const include = (name, extra={}) => render(path.resolve(path.dirname(file),name+'.ejs'), {...locals,...extra});
    let code='let out="";\n', last=0;
    for (const m of src.matchAll(/<%([#=-]?)([\s\S]*?)%>/g)) {
        code+='out+='+JSON.stringify(src.slice(last,m.index))+';\n';
        if (m[1]==='=') code+='out+=escape('+m[2]+');\n';
        else if (m[1]==='-') code+='out+=String('+m[2]+');\n';
        else if(m[1]!=='#') code+=m[2]+'\n';
        last=m.index+m[0].length;
    }
    code+='out+='+JSON.stringify(src.slice(last))+';return out;';
    return Function('include','escape',...Object.keys(locals),code)(include,escape,...Object.values(locals));
}
console.log(render(path.join(root,'views/map.ejs'),{
    items, media:[], snapshot, year:2025, lastYear:2025, title:'Impact map', pathName:'/impact-map',
    cms:{sections:[]}, demo:false, portal:false, fieldApp:false, number:String, date:String,
    href:encodeURIComponent, then:{locations:3,entries:3}, now:{locations:28,entries:32,asOf:'Dec 3, 2026'},
    office:require(path.join(root,'lib/office-contact')).defaults
}));
'''


def html(snapshot='now', count=28):
    return subprocess.check_output(['node', '-e', renderer, str(site), snapshot, str(count)], text=True)


leaflet = '''() => {
    window.pinCount = 0;
    const pane = {style:{}};
    const map = {createPane(){},getPane(){return pane},setView(){return this},fitBounds(){},invalidateSize(){}};
    const layer = {addTo(){return this},clearLayers(){window.pinCount=0}};
    window.L = {map:()=>map,divIcon:()=>({}),layerGroup:()=>layer,
        marker:()=>({addTo(){window.pinCount++;return this},bindPopup(){},bindTooltip(){}}),
        geoJSON:()=>({addTo(){}})};
    window.fetch = async () => ({ok:true,json:async()=>({})});
}'''

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    page = browser.new_page(viewport={'width':1440,'height':900})
    errors = []

    def load(snapshot='now', count=28, with_map=True):
        global page
        viewport = page.viewport_size
        page.close()
        page = browser.new_page(viewport=viewport)
        page.route('**/*', lambda route: route.abort())
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_content(html(snapshot,count), wait_until='domcontentloaded')
        page.add_style_tag(content=(site/'public/styles.css').read_text())
        if with_map:
            page.evaluate(leaflet)
        else:
            page.evaluate('delete window.L')
        page.add_script_tag(content=(site/'public/site.js').read_text())

    def visible():
        return page.locator('[data-impact-location]:visible').count()

    def counter():
        return page.locator('[data-directory-count]').inner_text()

    load()
    assert visible() == 10 and '1–10 of 28' in counter()
    assert page.evaluate('window.pinCount') == 28
    assert page.locator('[data-directory-prev]').is_disabled()
    page.locator('[data-directory-next]').click()
    assert visible() == 10 and '11–20 of 28' in counter()
    page.locator('[data-directory-next]').click()
    assert visible() == 8 and '21–28 of 28' in counter()
    assert page.locator('[data-directory-next]').is_disabled()
    assert page.evaluate('window.pinCount') == 28
    page.locator('[data-directory-prev]').click()
    assert '11–20 of 28' in counter()
    page.locator('[data-map-type]').select_option('business')
    assert visible() == 8 and '1–8 of 8' in counter()
    assert page.evaluate('window.pinCount') == 8
    assert page.locator('[data-directory-pagination]').is_hidden()
    page.locator('[data-map-category]').select_option('Education Support')
    assert visible() == 0 and page.locator('[data-directory-empty]').is_visible()
    page.locator('[data-map-type]').select_option('project')
    assert visible() == 10 and '1–10 of 12' in counter()
    assert page.evaluate('window.pinCount') == 12
    page.locator('[data-directory-next]').click()
    assert visible() == 2 and '11–12 of 12' in counter()
    page.locator('[data-map-category]').select_option('uncategorized')
    assert visible() == 0
    page.locator('[data-map-type]').select_option('all')
    assert visible() == 8
    assert page.locator('[data-impact-location]:visible a').first.get_attribute('href') == '/businesses/ref-20'
    page.locator('[data-map-category]').select_option('all')
    assert visible() == 10 and '1–10 of 28' in counter()
    for width in (1440, 768, 390, 320):
        page.set_viewport_size({'width':width,'height':900})
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
    load('then', 3)
    assert visible() == 3 and '1–3 of 3' in counter()
    assert page.locator('.impact-snapshot [aria-current=page]').inner_text().strip() == 'Show Then'
    assert page.locator('[data-directory-pagination]').is_hidden()
    load('then', 0)
    assert visible() == 0 and page.locator('[data-directory-empty]').is_visible()
    load(with_map=False)
    assert visible() == 10
    page.locator('[data-map-type]').select_option('business')
    assert visible() == 8 and 'could not load' in page.locator('.map-status').inner_text()
    assert not errors, errors
    browser.close()
print('PASS: 28-location pagination (10/10/8), previous/next, marker independence, combined filters, reset, empty and historical snapshots, links, 320–1440px overflow, missing Leaflet fallback.')
