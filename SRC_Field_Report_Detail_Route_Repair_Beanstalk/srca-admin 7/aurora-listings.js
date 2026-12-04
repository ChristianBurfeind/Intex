// Shared Aurora work catalog: the public site and field app already read these tables.
const db = require('../SRCA-public site/lib/db');
const { randomUUID } = require('node:crypto');
const valid = (s, max) => typeof s === 'string' && !!s.trim() && s.trim().length <= max;
const fail = (status, error) => Object.assign(new Error(error), { status });
// Read the shared work catalog and pillar options together; a business row identifies business work.
async function catalog() {
  const [entries, pillars] = await Promise.all([
    db.all(`SELECT w.work_ref AS id,w.name,w.description,w.location_label AS location,w.pillar_code AS pillar,
      w.status,w.start_date AS "startDate",b.work_ref AS business_ref,b.operating_cost_note AS progress
      FROM work_items w LEFT JOIN businesses b USING(work_ref) ORDER BY w.name`),
    db.all('SELECT pillar_code AS code,name FROM pillars ORDER BY name')
  ]);
  return { entries: entries.map(x => ({ ...x, kind: x.business_ref ? 'businesses':'projects' })), pillars };
}
// Validate the requested catalog action before opening a transaction that changes shared work data.
async function mutate(id, action, data) {
  if (!['create','edit','publish','archive','restore'].includes(action)) throw fail(400,'Invalid action');
  if (action === 'create' || action === 'edit') {
    if (!valid(data?.name,120) || !valid(data?.description,2000) || !valid(data?.location,120) ||
        !valid(data?.pillar,60) || !['projects','businesses'].includes(data?.kind))
      throw fail(400,'Complete the name, description, location, type, and area of work.');
  }
  return db.transaction(async tx => {
    if (action === 'create' || action === 'edit') {
      const [pillar] = await tx.all('SELECT pillar_code FROM pillars WHERE pillar_code=?',[data.pillar]);
      if (!pillar) throw fail(400,'Choose a valid area of work.');
    }
    const current = id ? (await tx.all(`SELECT w.work_ref,w.status,b.work_ref AS business_ref FROM work_items w
      LEFT JOIN businesses b USING(work_ref) WHERE w.work_ref=?`,[id]))[0] : null;
    if (id && !current) throw fail(404,'Project or business not found.');
    if (action === 'create') {
      const ref = 'WEB-' + randomUUID();
      await tx.run(`INSERT INTO work_items (work_ref,pillar_code,name,description,status,start_date,location_label)
        VALUES (?,?,?,?,?,?,?)`,[ref,data.pillar,data.name.trim(),data.description.trim(),'draft',data.startDate || null,data.location.trim()]);
      if (data.kind === 'businesses') await tx.run('INSERT INTO businesses (work_ref,operating_cost_note) VALUES (?,?)',[ref,String(data.progress||'').slice(0,2000)]);
      return { id:ref,status:'draft' };
    }
    if (action === 'edit') {
      if ((!!current.business_ref) !== (data.kind === 'businesses')) throw fail(400,'Record type cannot be changed after creation.');
      await tx.run(`UPDATE work_items SET pillar_code=?,name=?,description=?,location_label=?,start_date=? WHERE work_ref=?`,
        [data.pillar,data.name.trim(),data.description.trim(),data.location.trim(),data.startDate||null,id]);
      if (current.business_ref) await tx.run('UPDATE businesses SET operating_cost_note=? WHERE work_ref=?',[String(data.progress||'').slice(0,2000),id]);
    } else {
      const next = action === 'archive' ? 'archived' : action === 'publish' ? 'active' : 'active';
      await tx.run('UPDATE work_items SET status=? WHERE work_ref=?',[next,id]);
    }
    return {id,status: action === 'archive' ? 'archived' : action === 'publish' || action === 'restore' ? 'active' : current.status};
  });
}
module.exports = {catalog,mutate};
