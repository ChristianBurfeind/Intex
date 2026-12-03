(function(root){
const S=(key,label,options)=>({key,label,options}), N=(key,label)=>({key,label,number:true}), T=(key,label)=>({key,label});
const categories=['Education Support','Housing Repair/Improvement','Clean Water and Sanitation (WASH)','Humanitarian Assistance'];
const M=(key,label,options)=>({...S(key,label,options),multi:true});
const has=(v,x)=>Array.isArray(v)?v.includes(x):v===x;
function fields(c,d={},version=2){switch(c){case categories[0]:return [(version===1?S:M)('support','Support provided',['School fees','Uniforms','Books or supplies','Mentoring']),T('school','School or program'),T('term','Term or school year'),N('students','Students supported'),...(has(d.support,'School fees')?[N('fees','Students whose fees were covered')]:[]),...(['Uniforms','Books or supplies'].some(x=>has(d.support,x))?[T('item','Item distributed'),N('quantity','Quantity distributed')]:[]),...(has(d.support,'Mentoring')?[N('sessions','Sessions held')]:[])];case categories[1]:return [(version===1?S:M)('aid','Aid provided',['Assessment','Repair','Rebuilding','Materials delivery']),N('households','Households assisted'),S('status','Work status',['Assessed','In progress','Completed','Blocked']),...(['Repair','Rebuilding'].some(x=>has(d.aid,x))?[{...S('work','Work performed',['Roof','Walls','Floors','Structural reinforcement','Other']),multi:true}]:[]),...(d.status==='Completed'?[N('repaired','Homes repaired'),N('rebuilt','Homes rebuilt')]:d.status==='Blocked'?[T('blocked','What prevented completion?')]:[])];case categories[2]:return [(version===1?S:M)('activity','Visit activity',['Installation','Inspection','Repair']),{...S('components','Components worked on or checked',['Water tank','Toilet','Shower','Sink']),multi:true},S('condition','Station condition',['Fully working','Partially working','Out of service']),...(has(d.activity,'Installation')?[N('stations','Stations completed this visit')]:[]),...(['Inspection','Repair'].some(x=>has(d.activity,x))?[T('issue','Issue found'),T('action','Action taken')]:[]),S('reach','Reporting reach?',['No','Yes']),...(d.reach==='Yes'?[N('people','People served'),S('certainty','Count type',['Confirmed','Estimated'])]:[])];case categories[3]:return [(version===1?S:M)('aid','Aid provided',['Food','Emergency supplies','Other']),...(version!==1&&has(d.aid,'Other')?[{...T('otherAid','Describe other assistance'),max:120}]:[]),N('households','Households assisted'),S('status','Delivery status',['Planned','Partial','Completed']),...( ['Partial','Completed'].includes(d.status)?[{key:'items',label:'Items distributed',items:true}]:[]),...(d.status==='Partial'?[T('needed','What is still needed?')]:[])];default:return []}}
function validate(c,d,version=2){if(!categories.includes(c)||!d||typeof d!=='object')return false;return fields(c,d,version).every(f=>{const v=d[f.key];return f.items?Array.isArray(v)&&v.length>0&&v.length<=30&&v.every(i=>typeof i.item==='string'&&i.item.trim()&&i.item.length<=200&&Number.isSafeInteger(i.quantity)&&i.quantity>0&&i.quantity<=2147483647&&typeof i.unit==='string'&&i.unit.trim()&&i.unit.length<=200):f.multi?Array.isArray(v)&&v.length>0&&new Set(v).size===v.length&&v.every(x=>f.options.includes(x)):f.options?f.options.includes(v):f.number?Number.isSafeInteger(v)&&v>=0&&v<=2147483647:typeof v==='string'&&v.trim().length>0&&v.length<=(f.max||200)})}
const currentVersion = 3;
function currentFields(category, details = {}, version = currentVersion) {
  const result = fields(category,details,version);
  if (version < currentVersion) return result;

  switch (category) {
    case categories[1]: {
      const repair = has(details.aid,'Repair');
      const rebuild = has(details.aid,'Rebuilding');
      return result.filter(field =>
        (field.key !== 'repaired' || repair) && (field.key !== 'rebuilt' || rebuild)
      ).map(field => field.key === 'work' ? {...field,label:'Work areas involved'} : field);
    }
    case categories[2]: {
      const working = details.condition === 'Fully working';
      const inspected = has(details.activity,'Inspection');
      const repaired = has(details.activity,'Repair');
      const showIssue = !working && Boolean(details.condition);
      const filtered = result.filter(field => !['issue','action'].includes(field.key));
      const reachIndex = filtered.findIndex(field => field.key === 'reach');
      const followUp = [];
      if (showIssue) followUp.push(T('issue','What is not working?'));
      if (working && inspected) followUp.push({...T('issue','Issue found, if any'),optional:true});
      if (showIssue || repaired || (working && inspected)) followUp.push({...T('action','Action taken, if any'),optional:true});
      filtered.splice(reachIndex,0,...followUp);
      return filtered;
    }
    case categories[3]: {
      const filtered = result.filter(field => field.key !== 'households');
      if (['Partial','Completed'].includes(details.status)) {
        const statusIndex = filtered.findIndex(field => field.key === 'status');
        filtered.splice(statusIndex+1,0,N('households','Households assisted'));
      }
      return filtered;
    }
    default:
      return result;
  }
}
function validateCurrent(category, details, version = currentVersion) {
  if (version < currentVersion) return validate(category,details,version);
  if (!categories.includes(category) || !details || typeof details !== 'object') return false;
  if (category === categories[0] && has(details.support,'School fees') && details.fees > details.students) return false;
  return currentFields(category,details,version).every(field => {
    const value = details[field.key];
    if (field.optional && (value == null || value === '')) return true;
    if (field.items) {
      return Array.isArray(value) && value.length > 0 && value.length <= 30 && value.every(item =>
        item && typeof item.item === 'string' && item.item.trim() && item.item.length <= 200 &&
        Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 2147483647 &&
        typeof item.unit === 'string' && item.unit.trim() && item.unit.length <= 200);
    }
    if (field.multi) return Array.isArray(value) && value.length > 0 &&
      new Set(value).size === value.length && value.every(item => field.options.includes(item));
    if (field.options) return field.options.includes(value);
    if (field.number) return Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
    return typeof value === 'string' && value.trim().length > 0 && value.length <= (field.max || 200);
  });
}
const api={categories,fields:currentFields,validate:validateCurrent,currentVersion};if(typeof module!=='undefined')module.exports=api;else root.ReportFields=api;
})(globalThis);
