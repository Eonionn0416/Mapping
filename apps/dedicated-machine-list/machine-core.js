const text=value=>String(value??'').trim();
const key=value=>text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
export const devicePrefix=value=>text(value).toUpperCase().slice(0,6);
export function machineSheetIdentity(source){
 return /^Bosten[ _-]+0*354\s*LD$/i.test(text(source))?{customer:'MNT',device:'M88RT5',lead:'354'}:null;
}
export function leadNumber(value){
 const digits=text(value).match(/^(\d{1,5})(?:\s*(?:LD|LEAD|PINS?))?$/i)?.[1];
 return digits?String(Number(digits)):'';
}
export const operationCode=value=>text(value).toUpperCase().replace(/^\d+$/,code=>code.padStart(3,'0'));
export function toolsIn(value){
 return [...new Set((text(value).replace(/\([^)]*\)/g,' ').toUpperCase().match(/\b(?:[A-Z]+\/)?[A-Z]+\d{2,}[A-Z]?\b/g)||[]))];
}
function dateIn(value){
 const m=text(value).match(/\b(\d{2}|\d{4})[./-](\d{1,2})[./-](\d{1,2})\b/);
 return m?[m[1].padStart(4,'0').replace(/^00/,'20'),m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-'):'';
}
export function pcnStatus(value){
 const s=text(value);
 if(/\b(?:REJECT(?:ED|ION)?|DECLINED|NOT\s+APPROVED|CANCEL(?:LED|ED)?)\b/i.test(s))return 'Rejected';
 if(/\b(?:APPROVED?|DONE)\b/i.test(s))return 'Approved';
 if(/\b(?:ON[\s-]*GOING|IN[\s-]*PROGRESS)\b/i.test(s))return 'On going';
 if(/\bPLAN(?:NED)?\b/i.test(s))return 'Planned';
 return '미확인';
}
function eventFrom(heading,value,model,footer,slot){
 const number=text(heading).match(/\bEXP(?:ANSION)?\s*#?\s*(\d+)/i)?.[1]||'';
 const level=text(heading).match(/\b(?:LV|LEVEL)\s*#?\s*([123])\b/i)?.[1]||'';
 const announced=dateIn(heading),date=dateIn(footer),status=pcnStatus(footer);
 const tools=toolsIn(value);
 return {number,level,announced,date,status,note:text(footer),tools,model:text(model),slot,
  history:[{date,status,note:text(footer),tools}]};
}
export function expansionsFor(row){
 if(row.expansions)return row.expansions;
 return Object.entries(row.fields).flatMap(([heading,value],i)=>{
  if(!/\bEXP(?:ANSION)?\s*#?\s*\d+/i.test(heading))return [];
  const event=eventFrom(heading,value,'','',i);
  return event.tools.length?[event]:[];
 });
}
export function parseMachineWorkbook(workbook,XLSX){
 const sheets=workbook.SheetNames.map(name=>[name,XLSX.utils.sheet_to_json(workbook.Sheets[name],{header:1,defval:'',raw:false,blankrows:true})]);
 const leads=new Map();
 for(const [,rows] of sheets){
  const i=rows.findIndex(row=>row.some(v=>key(v)==='DEVICE')&&row.some(v=>['LEAD','LD'].includes(key(v))));
  if(i<0)continue;
  const device=rows[i].findIndex(v=>key(v)==='DEVICE'),ld=rows[i].findIndex(v=>['LEAD','LD'].includes(key(v)));
  for(const row of rows.slice(i+1)){
   const prefix=devicePrefix(row[device]),lead=leadNumber(row[ld]);
   if(prefix&&lead){if(!leads.has(prefix))leads.set(prefix,new Set());leads.get(prefix).add(lead);}
  }
 }
 const registrations=sheets.flatMap(([source,rows])=>{
  const headers=rows.flatMap((row,i)=>row.some(v=>key(v)==='QUALTOOL')&&row.some(v=>key(v)==='OPERCODE')?[i]:[]);
  const sheetLead=text(source).match(/(?:^|[^\d])(\d{2,5})\s*LD\b/i)?.[1]||'';
  return headers.flatMap((index,section)=>{
   const details=rows[index-1]||[];
   const alias=machineSheetIdentity(source);
   const customer=text(details[0])==='QA Customer'?text(details[1]).toUpperCase():alias?.customer||'';
   const sectionDevice=customer&&text(details[2])==='Device'?text(details[3]):'';
   const sectionLead=customer&&text(details[4])==='LD'?leadNumber(details[5]):'';
   const devices=(sectionDevice||alias?.device||source).split(/[,;/]+/).map(v=>devicePrefix(v.replace(/\s+\d+\s*LD\b/i,''))).filter(Boolean);
   const headings=rows[index],col=name=>headings.findIndex(v=>key(v)===name),qual=col('QUALTOOL');
   const process=col('PROCESS'),stage=col('STAGE'),operation=col('OPERCODE'),model=col('MACHINEMODEL');
   const sectionRows=rows.slice(index+1,headers[section+1]??rows.length);
   const footerIndex=sectionRows.findIndex(row=>row.some(v=>key(v)==='STATUS'));
   const footer=sectionRows[footerIndex]||[];
   const expansionColumns=headings.flatMap((v,i)=>i>qual&&(
    /\bEXP(?:ANSION)?\s*#?\s*\d+/i.test(v)||key(v)==='TBD'||(key(headings[i-1])==='MACHINEMODEL'&&pcnStatus(footer[i])!=='미확인')
   )?[i]:[]);
   let lastProcess='';
   return sectionRows.slice(0,footerIndex<0?undefined:footerIndex).flatMap(row=>{
    if(text(row[process]))lastProcess=text(row[process]);
    const expansions=expansionColumns.map(i=>eventFrom(headings[i],row[i],key(headings[i-1])==='MACHINEMODEL'?row[i-1]:'',footer[i],i)).filter(e=>e.tools.length);
    const qualTools=toolsIn(row[qual]);
    if(!lastProcess||(!text(row[operation])&&!qualTools.length&&!expansions.length&&!text(row[stage])))return [];
    const fields={'Process':lastProcess,'Stage':text(row[stage]),'Machine/Model':text(row[model]),'Oper Code':text(row[operation]),'Qual Tool':text(row[qual])};
    return devices.map(device=>({device,source,customer,lead:sectionLead||alias?.lead||leadNumber(sheetLead)||([...leads.get(device)||[]].length===1?[...leads.get(device)][0]:''),fields,qualTools,expansions}));
   });
  });
 });
 const combined=new Map();
 for(const row of registrations){
  const id=registrationKey(row),prior=combined.get(id);
  if(!prior){combined.set(id,row);continue;}
  prior.qualTools=[...new Set([...prior.qualTools,...row.qualTools])];
  for(const event of row.expansions){
   const same=prior.expansions.find(e=>e.slot===event.slot);
   if(!same){prior.expansions.push(event);continue;}
   same.tools=[...new Set([...same.tools,...event.tools])];
   same.history[0].tools=same.tools;
  }
 }
 return [...combined.values()];
}
const registrationKey=r=>JSON.stringify([r.customer||'',devicePrefix(r.device),r.lead||'',...['Process','Stage','Oper Code'].map(k=>key(r.fields[k]))]);
export function mergeMachineRows(previous=[],incoming=[]){
 const merged=new Map(previous.map(r=>[registrationKey(r),r]));
 for(const row of incoming){
  const id=registrationKey(row),old=merged.get(id);
  if(!old){merged.set(id,row);continue;}
  const expansions=[...(old.expansions||[])];
  for(const event of row.expansions||[]){
   const i=expansions.findIndex(prior=>prior.number&&event.number
    ? prior.number===event.number&&prior.level===event.level&&(!prior.announced||!event.announced||prior.announced===event.announced)
    : prior.slot===event.slot&&prior.tools.some(tool=>event.tools.includes(tool)));
   if(i<0){expansions.push(event);continue;}
   const prior=expansions[i],history=[...new Map([...prior.history,...event.history].map(item=>[JSON.stringify(item),item])).values()];
   expansions[i]={...event,history};
  }
  const oldQual=old.qualTools||toolsIn(old.fields['Qual Tool']);
  merged.set(id,{...row,expansions,previousQual:[...new Set([...(old.previousQual||[]),...oldQual])].filter(tool=>!row.qualTools.includes(tool))});
 }
 return [...merged.values()];
}
export function aiProcessInfo(book,sections){
 const operations=new Map(),leads=new Set();
 for(const rows of Object.values(book)){
  const parts=sections(rows);
  for(const item of parts.filter(s=>s.header)){
   const code=operationCode(item.code);
   operations.set(JSON.stringify([code,item.name]),{code,name:item.name});
  }
  const meta=parts[0]?.rows||[];
  for(let i=0;i<meta.length;i++)for(const [col,value] of Object.entries(meta[i].cells)){
   if(!['LEAD','LD','LEADCOUNT'].includes(key(value)))continue;
   const cells=Object.values(meta[i].cells),candidate=meta[i+1]?.r===meta[i].r+1?leadNumber(meta[i+1].cells[col]):'';
   const lead=candidate||leadNumber(cells[cells.indexOf(value)+1]);
   if(lead)leads.add(lead);
  }
 }
 return {leads:[...leads],operations:[...operations.values()]};
}
