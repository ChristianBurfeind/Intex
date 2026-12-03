const db = require('./db');
const email = require('./email');
const values = ['low', 'medium', 'high', 'unknown'];
const enabled = () => Boolean(process.env.GEMINI_API_KEY && process.env.SRCA_AI_MODEL);
const fail = (status,message) => Object.assign(new Error(message),{status});
const subject = 'Re: Your inquiry to Solomon Rise & Care Association';

async function options() {
  const [types,pillars,staff] = await Promise.all([
    db.all('SELECT inquiry_type_code AS code,label FROM inquiry_types ORDER BY code'),
    db.all('SELECT pillar_code AS code,name AS label FROM pillars ORDER BY code'),
    db.all("SELECT staff_ref AS code, concat_ws(' ',first_name,last_name) AS label,role_code FROM staff_accounts WHERE account_status='active' AND role_code IN ('admin','editor') ORDER BY code")
  ]);
  return {types,pillars,staff,values};
}
function validate(input, choices) {
  if (!choices.types.some(({code})=>code===input?.type)
    || !choices.pillars.some(({code})=>code===input.pillar)
    || !values.includes(input.value) || typeof input.spam !== 'boolean'
    || !(input.owner === null || choices.staff.some(({code})=>code===input.owner))) {
    throw fail(400,'Choose a valid type, pillar, value, spam flag, and owner.');
  }
  const {type,pillar,value,spam,owner} = input;
  return {type,pillar,value,spam,owner};
}
async function generate(instructions, context) {
  if (!enabled()) throw fail(503,'AI is not configured.');
  try {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',{
      method:'POST',signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Bearer '+process.env.GEMINI_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({
        model:process.env.SRCA_AI_MODEL,response_format:{type:'json_object'},
        messages:[{role:'system',content:instructions},{role:'user',content:JSON.stringify(context)}]
      })
    });
    if (!response.ok) throw Error('Provider response failed');
    const result = await response.json();
    return JSON.parse(result.choices[0].message.content);
  } catch {
    throw fail(502,'AI generation failed. Try again or handle the inquiry manually.');
  }
}

async function inquiry(ref) {
  const [row] = await db.all('SELECT inquiry_ref,email,message,inquiry_type_code,assigned_staff_ref,consent_to_contact FROM inquiries WHERE inquiry_ref=?',[ref]);
  if (!row) throw fail(404,'Inquiry not found.');
  return row;
}
async function state(ref) {
  const [record] = await db.all('SELECT * FROM inquiry_ai WHERE inquiry_ref=?',[ref]);
  return record ?? null;
}
async function triage(ref) {
  if (await state(ref)) return;
  const [row, choices, interests] = await Promise.all([
    inquiry(ref), options(),
    db.all('SELECT pillar_code FROM inquiry_pillars WHERE inquiry_ref=? ORDER BY pillar_code',[ref])
  ]);
  // Send derived signals and catalog codes only. Raw inquiry text and contact data stay in Aurora.
  const message = row.message || '';
  const topicSignals = {
    education:/school|student|education|tuition/i.test(message),
    basicNeeds:/water|sanitation|shelter|housing/i.test(message),
    jobs:/jobs?|employment|business|training/i.test(message),
    funding:/donat|funding|sponsor|grant/i.test(message),
    partnership:/partner|volunteer|collaborat/i.test(message),
  };
  const answer = await generate(
    'Return JSON with type, pillar, value, spam (boolean), owner (an allowed code or null). Use only allowed codes. Value means follow-up potential, never a judgment about the person. Use unknown or null if evidence is weak. Spam is a review flag only.',
    {submittedType:row.inquiry_type_code, selectedPillars:interests.map(item=>item.pillar_code), topicSignals,
      links:(message.match(/https?:\/\//gi)||[]).length, length:message.length,
      assignedOwner:choices.staff.some(item=>item.code===row.assigned_staff_ref)?row.assigned_staff_ref:null,
      types:choices.types, pillars:choices.pillars, values,
      owners:choices.staff.map(({code,role_code})=>({code,role:role_code}))}
  );
  const suggestion = validate(answer,choices);
  await db.run('INSERT INTO inquiry_ai(inquiry_ref,suggestion) VALUES (?,?::jsonb) ON CONFLICT DO NOTHING',[ref,JSON.stringify(suggestion)]);
}
async function review(ref, data, actor) {
  const record = await state(ref);
  if (!record) throw fail(409,'Generate triage before recording a review.');
  const decision = validate(data,await options());
  await db.transaction(async tx => {
    await tx.run('UPDATE inquiry_ai SET reviewed=?::jsonb WHERE inquiry_ref=?',[JSON.stringify(decision),ref]);
    await tx.run('INSERT INTO inquiry_ai_reviews(inquiry_ref,suggestion,decision,reviewed_by) VALUES (?,?::jsonb,?::jsonb,?)',
      [ref,JSON.stringify(record.suggestion),JSON.stringify(decision),actor]);
  });
}
async function draft(ref) {
  await triage(ref);
  const record = await state(ref);
  const {type,pillar} = record.reviewed || record.suggestion;
  const result = await generate(
    'Return JSON with a body string only. Draft a brief first reply from Solomon Rise & Care Association. Thank the sender and ask one relevant follow-up question if useful. Do not invent commitments, names, amounts, dates, or claim actions were taken.',
    {type,pillar}
  );
  if (typeof result?.body !== 'string' || !result.body.trim() || result.body.length > 4000) {
    throw fail(502,'AI returned an invalid draft.');
  }
  return result.body.trim();
}
async function send(ref,data,actor) {
  const body = typeof data?.body === 'string' ? data.body.trim() : '';
  if (data?.approved !== true || !body || body.length > 4000) throw fail(400,'Approve a reply of up to 4,000 characters.');
  if (!email.enabled()) throw fail(503,'Email delivery is not configured.');
  const row = await inquiry(ref);
  if (!row.consent_to_contact) throw fail(409,'This inquiry has no consent to contact.');
  const claimed = await db.all(
    "UPDATE inquiry_ai SET reply_body=?,reply_state='sending',approved_by=?,approved_at=now() WHERE inquiry_ref=? AND reply_state IS NULL RETURNING inquiry_ref",
    [body,actor,ref]
  );
  if (!claimed.length) throw fail(409,'Generate triage first, or check the existing reply delivery status.');
  try {
    await email.smtpSend({to:row.email,subject,text:body});
  } catch {
    await db.run("UPDATE inquiry_ai SET reply_state='unconfirmed' WHERE inquiry_ref=?",[ref]);
    throw fail(502,'Delivery could not be confirmed. Check your mail system before trying another channel.');
  }
  await db.run("UPDATE inquiry_ai SET reply_state='sent' WHERE inquiry_ref=?",[ref]);
}
module.exports = {enabled, options, state, triage, review, draft, send};
