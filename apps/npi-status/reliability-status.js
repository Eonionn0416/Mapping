(function(g){
const norm=v=>String(v??'').trim().toUpperCase().replace(/\s+/g,''),customer=v=>{const c=norm(v);return /^(AST|AUSTIN|BDR)$/.test(c)?'BDR':c==='MSL'?'MTK':c;};
const lots=v=>(Array.isArray(v)?v:[v]).flatMap(x=>String(x??'').split(/[,;\r\n]+/)).map(norm).filter(Boolean);
const isFinal=v=>/^(?:final|full)\s*(?:(?:qual(?:ification)?|rel(?:iability)?)\s*)*(?:report)?$/i.test(String(v||'').trim());
const ongoing=/on\s*going|in\s*progress|진행\s*중|running|\bwip\b/i;
const done=/^(?:done|complete[d]?|finish(?:ed)?|closed|pass|approved|완료|종료)$/i;
function stateOf(records){
 const states=records.flatMap(record=>{
  if(record.manualDone===true)return ['done'];
  const status=String(record.status??'').trim();
  if(ongoing.test(status))return ['ongoing'];
  if(record.manualDone===false)return ['pending'];
  if(!status||status==='-')return [];
  return [done.test(status)?'done':'pending'];
 });
 if(states.includes('ongoing'))return 'ongoing';
 return states.length&&states.every(state=>state==='done')?'done':'pending';
}
function index(rows){
 const groups=new Map();
 for(const row of rows){
  const cust=customer(row.customer||(String(row.sourceFileName||'').match(/\b(MNT|MTK|AST|BDR|MSL|PRD|ION)\b/i)||[])[1]);
  const key=JSON.stringify([cust,row.relNo||row.sheetName,row.sheetName]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push({...row,_customer:cust});
 }
 return [...groups.values()].map(group=>{
  const file=group.map(row=>row.sourceFileName||'').sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).at(-1);
  const current=group.filter(row=>(row.sourceFileName||'')===file);
  const reports=new Map();
  for(const row of current)for(const report of row.planReports||[]){
   if(isFinal(report.label))reports.set(norm(report.label),{status:report.approval});
  }
  const items=[];
  for(const row of current){
   if(isFinal(row.relItem))reports.set(norm(row.relItem),row);
   else items.push(row);
  }
  return {
   customer:current[0]._customer,
   relNo:current[0].relNo||current[0].sheetName,
   lots:new Set(current.flatMap(row=>[...lots(row.planLots),...lots(row.assyLot),...lots(row.ftLot),
    ...(row.planT0Results||[]).flatMap(entry=>lots(entry.Lot??entry.lot))])),
   state:stateOf([...items,...reports.values()])
  };
 });
}
function matching(ids,cust,plans,lotMatches=(a,b)=>a===b){
 const keys=new Set(ids.map(norm));
 return plans.filter(plan=>(!plan.customer||plan.customer===customer(cust))&&
  [...keys].some(key=>[...plan.lots].some(lot=>lotMatches(key,lot,customer(cust)))));
}
function sheetStatus(rows,plans,lotMatches){
 const linked=rows.flatMap(row=>matching(row.ids,row.customer,plans,lotMatches));
 if(linked.some(plan=>plan.state==='ongoing'))return 'ongoing';
 if(linked.length&&linked.every(plan=>plan.state==='done'))return 'done';
 return '';
}
function resolve(lot,cust,plans,lotMatches){
 const match=matching([lot],cust,plans,lotMatches);
 const status=match.some(plan=>plan.state==='ongoing')?'On going':
  match.length&&match.every(plan=>plan.state==='done')?'Done':'';
 return {status,relNos:[...new Set(match.map(plan=>plan.relNo))]};
}
g.NPIReliability={index,resolve,isFinal,sheetStatus};
if(typeof module!=='undefined')module.exports=g.NPIReliability;
})(globalThis);
