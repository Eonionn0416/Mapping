import {norm,customer,stages,normalizeSheets,groupSheets,deviceGroup} from './workflow.js?v=20261217-wafer';
import {machineSheetIdentity,devicePrefix,leadNumber,operationCode,toolsIn,expansionsFor,parseMachineWorkbook,mergeMachineRows,aiProcessInfo} from '../dedicated-machine-list/machine-core.js?v=20261211-bosten';
import {mtkLotsMatch} from '../../shared/mtk-lot.js?v=20261204-npi';
import {ownerButton,ownerFilter} from './owners.js?v=20261210-multi';
import '../daily-tracker/tracker-core.js?v=74';

const $=id=>document.getElementById(id);
const machineView=document.querySelector('main').dataset.view==='machines';
const worker=new URLSearchParams(location.search).has('qaImportWorker');
const url=new URLSearchParams(location.search);
const cacheKey='npi-workflow-v2';
const standard=['MTK','MNT','PRD','BDR','ION'];
const api=()=>import('../../shared/qa-cloud.js?v=20261204-npi-reset');
let sheets=[], records=[], active=customer(url.get('qaCustomer'))||'MTK', plans=[], equipment=[], busy=false, initialized=false;
let equipmentRequest=0, activeDevice='';
let aiRecords=[],aiReady=false,activeAi='';
const aiWorkbooks=new Map();
const machinePurpose='Dedicated Machine List',evidencePurpose='Dedicated Machine Qual Evidence';
function add(map,key,value){
 if(!map.has(key))map.set(key,[]);
 map.get(key).push(value);
}
let dailyBySheet=new Map(),dailyRecords=[];
if($('query'))$('query').value=url.get('qaLot')||url.get('qaDevice')||'';
const lotMatches=(a,b,code)=>code==='MTK'?mtkLotsMatch(a,b):Boolean(norm(a)&&norm(a)===norm(b));
const matchesLotQuery=(row,query)=>Boolean(query)&&row.ids.some(id=>
 row.customer==='MTK'?mtkLotsMatch(id,query)||(!query.includes('-')&&id.includes(query)):id.includes(query)
);
const dailyKey=row=>JSON.stringify([row.customer,row.sheet]);
const hasIdentifier=value=>Boolean(norm(value))&&!/^(?:-+|N\/?A|TBD|NONE|미부여|미정)$/.test(norm(value));

function buildDailyLinks(){
 dailyBySheet=new Map();
 for(const row of records){
  for(const entry of dailyRecords){
   if(entry.customer&&entry.customer!==row.customer)continue;
   if(!row.ids.some(id=>entry.lots.some(lot=>lotMatches(id,lot,row.customer))))continue;
   const key=dailyKey(row);
   if(!dailyBySheet.has(key))dailyBySheet.set(key,new Set());
   dailyBySheet.get(key).add(entry);
  }
 }
}
function localTrackerVersions(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('QADailyTracker',1);
  let absent=false;
  request.onupgradeneeded=()=>{absent=true;request.transaction.abort();};
  request.onerror=()=>absent?resolve([]):reject(request.error);
  request.onsuccess=()=>{
   const db=request.result;
   if(!db.objectStoreNames.contains('versions')){db.close();resolve([]);return;}
   const tx=db.transaction('versions');
   const read=tx.objectStore('versions').getAll();
   tx.oncomplete=()=>{db.close();resolve(read.result);};
   tx.onerror=()=>{db.close();reject(tx.error);};
  };
 });
}
async function loadDailyLinks(cloud){
 const local=await localTrackerVersions().catch(()=>[]);
 const remote=await cloud.rows('dailyTrackerVersions').catch(()=>[]);
 const versions=new Map(local.map(version=>[version.id,version]));
 for(const meta of remote)versions.set(meta.id,{...versions.get(meta.id),...meta});
 if(!versions.size&&localStorage.getItem('daily-tracker-seed-disabled-v1')!=='true'){
  await import('../daily-tracker/initial-data.js?v=35');
  const seed=globalThis.DailyTrackerInitial;
  if(seed)versions.set(seed.id,seed);
 }
 const latest=new Map();
 for(const version of [...versions.values()].sort((a,b)=>String(b.savedAtText).localeCompare(String(a.savedAtText)))){
  if(!latest.has(version.series))latest.set(version.series,version);
 }
 const loaded=await Promise.allSettled([...latest.values()].map(async version=>{
  const payload=version.payload||await cloud.loadTracker(version);
  return (payload.records||[]).filter(record=>record.state==='On going'||record.state==='Done').map(record=>{
   const ids=TrackerCore.identifiers(record);
   const code=customer(TrackerCore.cust(record.customer));
   const narrative=[record.title,record.body].join(' ').toUpperCase();
   const explicit=ids.lots.map(norm).filter(hasIdentifier);
   const explicitDevices=ids.devices.filter(hasIdentifier);
   const titleDevices=String(record.title||'').toUpperCase().match(/\b(?:MT\d{4}[A-Z0-9]*|BT\d{2}[A-Z]\d[A-Z0-9]*|M\d{2}[A-Z0-9]+|DP\d{3}[A-Z0-9]*)(?:-[A-Z0-9]+)?\b/g)||[];
   const extracted=narrative.match(/\b[A-Z][A-Z0-9]*\d[A-Z0-9]*\.\d+(?:-[1-9](?:[A-Z]\d)*[A-Z]?)?\b/g)||[];
   const lots=[...new Set(explicit.some(lot=>lot.includes('-'))?explicit:[...explicit,...extracted])];
   return {...record,customer:code,devices:explicitDevices.length?explicitDevices:titleDevices,
    lots:lots.filter(lot=>!lots.some(other=>lot!==other&&other.startsWith(lot+'-'))),versionId:version.id};
  });
 }));
 dailyRecords=loaded.flatMap(result=>result.status==='fulfilled'?result.value:[]);
 buildDailyLinks();
 render();
}

function node(tag,text){
 const element=document.createElement(tag);
 if(text!=null)element.textContent=text;
 return element;
}
function link(text,path,params){
 const a=node('a',text);
 a.href=path+(params?'?'+new URLSearchParams(params):'');
 return a;
}
function table(host,headers,rows){
 const wrap=node('div');wrap.className='npi-table';
 const grid=node('table');
 const head=grid.createTHead().insertRow();
 headers.forEach(value=>head.append(node('th',value)));
 const body=grid.createTBody();
 for(const values of rows){
  const tr=body.insertRow();
  for(const value of values){
   const cell=tr.insertCell();
   if(value instanceof Node)cell.append(value);
   else cell.textContent=value==null||value===''?'—':String(value);
  }
 }
 wrap.append(grid);host.append(wrap);
 return grid;
}
function detail(fields){
 const panel=node('details');
 panel.append(node('summary','원본 보기'));
 const list=node('dl');
 for(const [name,value] of Object.entries(fields||{})){
  if(value===''||value==null)continue;
  list.append(node('dt',name),node('dd',String(value)));
 }
 panel.append(list);
 return panel;
}
const fmt=value=>value==null?'—':Number(value).toLocaleString('ko-KR');
function relLinks(row){
 if(!['Bump Qual/PCN','Assy Qual/PCN','Assy Pre-MP'].includes(row.stage))return '';
 const area=node('div'),matched=new Map();
 for(const id of row.ids){
  const result=NPIReliability.resolve(id,row.customer,plans,lotMatches);
  for(const rel of result.relNos)matched.set(rel,{id,status:result.status});
 }
 for(const [rel,{id,status}] of matched){
  area.append(link(status?rel+' · '+status:rel,'../rel-schedule-alert/',{qaLot:id,qaRecord:rel}),node('br'));
 }
 return matched.size?area:'연결된 REL 없음';
}
function shipment(row){
 if(!row.tracking.length)return '';
 const site=row.process==='Bump'?'Chip Probe Site':row.process==='Assy'?'FT Site':'목적지 미분류';
 const container=node('div',site+' · ');
 for(const tracking of row.tracking){
  const a=node('a',tracking);
  a.href='https://www.dhl.com/global-en/home/tracking.html?tracking-id='+encodeURIComponent(tracking);
  a.target='_blank';a.rel='noopener';
  container.append(a,document.createTextNode(' '));
 }
 return container;
}
function stageSummary(rows){
 const lots=new Set(),quantities=new Map();
 for(const row of rows){
  const lot=norm(row.lot);
  lots.add(lot);
  if(!quantities.has(lot))quantities.set(lot,new Map());
  const byUnit=quantities.get(lot);
  if(row.qty!=null)byUnit.set(row.unit,row.qty);
  if(row.waferQty!=null)byUnit.set('Wafer',row.waferQty);
 }
 const counts=new Map();
 for(const byUnit of quantities.values())for(const [unit,qty] of byUnit)counts.set(unit,(counts.get(unit)||0)+qty);
 return lots.size?lots.size+' Lot · In '+([...counts].map(([unit,qty])=>fmt(qty)+' '+unit).join(' / ')||'—'):'—';
}
function stageIdentifiers(row){
 const markings=Object.entries(row.fields||{}).filter(([name])=>/marking/i.test(name)).map(([,value])=>String(value));
 return [...new Set([...row.ids.filter(id=>id!==norm(row.lot)),...markings])].join(' / ');
}
let stageDialog;
let npiAiCatalog;
function loadNpiAiCatalog(){
 if(!npiAiCatalog)npiAiCatalog=api().then(cloud=>cloud.rows('aibiDocuments')).catch(error=>{
  npiAiCatalog=null;
  throw error;
 });
 return npiAiCatalog;
}
const aiHeader=value=>norm(value).replace(/[^A-Z]/g,'');
const aiColumnNames=new Set(['AI','BI','AINO','BINO','AIBI','AIBINO','AINUMBER','BINUMBER','AIBINUMBER','AIORBI','AIORBINO','AIORBINUMBER']);
const deviceColumnNames=new Set(['DEVICE','DEVICENO','DEVICENUMBER','DEVICEREV','CUSTDEVICE','CUSTOMERDEVICE','CTMDEVICENAME','PRODUCT','PRODUCTNO','CHIPPRODUCTNO','ASSYPRODUCTNO']);
function npiDocumentMatches(records,reference,device,code){
 const compare=(a,b)=>QACatalog.compareRev(b.revision,a.revision)||String(b.updatedAtText||'').localeCompare(String(a.updatedAtText||''));
 const numberKey=value=>norm(String(value||'').trim().replace(/^(?:AI|BI)(?=[\s:])[\s:]*/i,''));
 if(reference)return [...new Map(String(reference).split(/[,;\r\n]+/).map(value=>{
  const clean=value.trim().replace(/©/g,'(C)').replace(/®/g,'(R)').replace(/（/g,'(').replace(/）/g,')');
  const kind=clean.match(/^(AI|BI)(?=[\s:])[\s:]*/i);
  const info=QACatalog.revisionInfo(kind?clean.slice(kind[0].length):clean);
  const matches=records.filter(record=>numberKey(record.number)===numberKey(info.number)&&
   (!kind||norm(record.kind)===norm(kind[1]))&&(!info.revision||norm(record.revision)===norm(info.revision)));
  const preferred=matches.filter(record=>customer(record.customer)===customer(code));
  const record=(preferred.length?preferred:matches).sort(compare)[0];
  return record?[record.id,{record,label:value.trim()}]:[];
 }).filter(item=>item.length)).values()];
 const matches=records.filter(record=>norm(record.kind)==='AI'&&aiDevicesForNpi(record).some(value=>norm(value)===norm(device)));
 const preferred=matches.filter(record=>customer(record.customer)===customer(code));
 const latest=new Map();
 for(const record of (preferred.length?preferred:matches).sort(compare)){
  if(!latest.has(numberKey(record.number)))latest.set(numberKey(record.number),record);
 }
 const record=[...latest.values()].sort((a,b)=>String(b.updatedAtText||'').localeCompare(String(a.updatedAtText||''))||compare(a,b))[0];
 return record?[{record,label:device}]:[];
}
function aiDevicesForNpi(record){
 return record.devices?.length?record.devices:String(record.device||'').split(/[,;\r\n]+/);
}
function renderWorkbookTable(host,source,catalog=[]){
 const matrix=source?.layout?.cells||source?.rows||[];
 if(!matrix.length){host.append(node('p','저장된 원본 셀 데이터가 없습니다.'));return;}
 const wrap=node('div');wrap.className='npi-table npi-excel-table';
 const grid=node('table'),body=grid.createTBody();
 const anchors=new Map(),covered=new Set();
 for(const {s,e} of source.layout?.merges||[]){
  if(s.r<0||s.c<0||e.r>=matrix.length||e.c>=256)continue;
  anchors.set(s.r+':'+s.c,{rows:e.r-s.r+1,cols:e.c-s.c+1});
  for(let row=s.r;row<=e.r;row++)for(let col=s.c;col<=e.c;col++){
   if(row!==s.r||col!==s.c)covered.add(row+':'+col);
  }
 }
 const width=Math.min(256,Math.max(...matrix.map(row=>row.length),...Array.from(anchors,([key,span])=>Number(key.split(':')[1])+span.cols)));
 let aiCol=-1,deviceCol=-1;
 matrix.forEach((row,r)=>{
  const keys=row.map(aiHeader);
  const header=keys.some(key=>deviceColumnNames.has(key))&&keys.some(key=>/^(?:SCK|CUST(?:OMER)?)?LOT(?:NO|ID|NUMBER)?$|^WAFERLOT(?:NO|ID)?$/.test(key));
  if(header){
   aiCol=keys.findIndex(key=>aiColumnNames.has(key));
   deviceCol=keys.findLastIndex(key=>deviceColumnNames.has(key));
  }
  const reference=aiCol>=0&&hasIdentifier(row[aiCol])?String(row[aiCol]).trim():'';
  const device=deviceCol>=0&&hasIdentifier(row[deviceCol])?String(row[deviceCol]).trim():'';
  const linked=!header&&(reference||device)?npiDocumentMatches(catalog,reference,device,source.customer):[];
  const linkCol=reference?aiCol:deviceCol;
  const tr=body.insertRow();
  const originalHeight=source.layout?.heights?.[r];
  if(originalHeight)tr.style.height=originalHeight+'px';
  for(let c=0;c<width;c++){
   const id=r+':'+c;
   if(covered.has(id))continue;
   const cell=tr.insertCell(),span=anchors.get(id);
   cell.textContent=row[c]??'';
   if(c===linkCol&&linked.length){
    cell.replaceChildren();
    linked.forEach(({record,label},i)=>{
     if(i)cell.append(' / ');
     const anchor=link(label,'../ai-bi-comparison/document-view.html',{id:record.id});
     anchor.target='_blank';anchor.rel='noopener';anchor.className='npi-ai-link';
     anchor.title=[record.kind,record.number,'Rev '+record.revision].join(' ');
     cell.append(anchor);
    });
   }
   if(span){cell.rowSpan=span.rows;cell.colSpan=span.cols;}
   const originalWidth=source.layout?.widths?.[c];
   if(originalWidth)cell.style.minWidth=Math.min(400,originalWidth)+'px';
   const color=source.layout?.fills?.[id];
   if(color&&/^[A-F0-9]{6}$/i.test(color))cell.style.backgroundColor='#'+color;
  }
 });
 wrap.append(grid);host.append(wrap);
}
function showStage(rows,stage){
 if(!stageDialog){
  stageDialog=node('dialog');
  stageDialog.className='npi-stage-dialog';
  stageDialog.setAttribute('aria-labelledby','npi-stage-dialog-title');
  document.body.append(stageDialog);
 }
 const sheet=rows[0].sheet;
 const header=node('header'),title=node('h2',sheet);
 title.id='npi-stage-dialog-title';
 const close=node('button','닫기');
 close.type='button';close.className='npi-dialog-close';close.onclick=()=>stageDialog.close();
 header.append(title,close);
 stageDialog.replaceChildren(header,node('p',stage+' · '+stageSummary(rows)));
 const source=sheets.find(item=>customer(item.customer)===active&&item.purpose===sheet);
 const workbookHost=node('div');
 stageDialog.append(workbookHost);
 renderWorkbookTable(workbookHost,source);
 if(source)loadNpiAiCatalog().then(catalog=>{
  if(!workbookHost.isConnected)return;
  workbookHost.replaceChildren();
  renderWorkbookTable(workbookHost,source,catalog);
 }).catch(error=>{
  if(workbookHost.isConnected)workbookHost.append(node('p','AI/BI 문서 목록 조회 실패 · '+error.message));
 });
 const linked=rows.filter(row=>row.tracking.length||relLinks(row) instanceof Node);
 if(linked.length){
  const details=node('details');
  details.append(node('summary','DHL / REL 연결'));
  table(details,['Lot','Wafer Run / Marking','DHL / 배송','REL'],linked.map(row=>[
   row.lot,stageIdentifiers(row),shipment(row),relLinks(row)
  ]));
  stageDialog.append(details);
 }
 const daily=[...(dailyBySheet.get(dailyKey(rows[0]))||[])];
 if(daily.length){
  const format=entries=>entries.map(entry=>[
   link(entry.title||'Daily Tracker','../daily-tracker/',{qaTitle:entry.title||'',qaVersion:entry.versionId}),
   entry.lots.join(' / '),entry.body,entry.dueDate
  ]);
  const headers=['Daily Tracker','Lot','Comment','Due date'];
  const ongoing=daily.filter(entry=>entry.state==='On going');
  const done=daily.filter(entry=>entry.state==='Done');
  stageDialog.append(node('h3',ongoing.length?'Daily Tracker · On going':'Daily Tracker'));
  if(ongoing.length)table(stageDialog,headers,format(ongoing));
  if(done.length){
   const details=node('details');
   details.append(node('summary','Done 코멘트 · '+done.length+'건'));
   table(details,headers,format(done));
   stageDialog.append(details);
  }
 }
 stageDialog.showModal();
}
function stageCell(rows,stage){
 if(!rows.length)return '';
 const bySheet=new Map(),cell=node('div');
 cell.className='npi-stage-buttons';
 for(const row of rows){
  if(!bySheet.has(row.sheet))bySheet.set(row.sheet,[]);
  bySheet.get(row.sheet).push(row);
 }
 for(const [sheet,sheetRows] of bySheet){
  const button=node('button',sheet);
  button.type='button';button.className='npi-stage-button';
  button.setAttribute('aria-haspopup','dialog');
  const status=NPIReliability.sheetStatus(sheetRows,plans,lotMatches);
  if(dailyBySheet.has(dailyKey(sheetRows[0])))button.classList.add('npi-daily-linked');
  if(sheetRows.some(row=>matchesLotQuery(row,norm($('query').value))))button.classList.add('npi-lot-hit');
  if(status){
   button.dataset.relStatus=status;
   const badge=node('small',status==='done'?'Done':'On going');
   badge.className='npi-rel-label';
   button.append(badge);
  }
  button.onclick=()=>showStage(sheetRows,stage);
  cell.append(button);
 }
 return cell;
}
function evaluationCell(entries){
 const byTitle=new Map(),cell=node('div');
 cell.className='npi-stage-buttons';
 for(const entry of entries){
  if(!byTitle.has(entry.title))byTitle.set(entry.title,[]);
  byTitle.get(entry.title).push(entry);
 }
 for(const [title,items] of byTitle){
  const button=node('button',title);
  button.type='button';button.className='npi-stage-button npi-daily-linked';
  button.setAttribute('aria-haspopup','dialog');
  button.onclick=()=>{
   if(!stageDialog){
    stageDialog=node('dialog');stageDialog.className='npi-stage-dialog';
    stageDialog.setAttribute('aria-labelledby','npi-stage-dialog-title');
    document.body.append(stageDialog);
   }
   const header=node('header'),heading=node('h2',title),close=node('button','닫기');
   heading.id='npi-stage-dialog-title';
   close.type='button';close.className='npi-dialog-close';close.onclick=()=>stageDialog.close();
   header.append(heading,close);
   stageDialog.replaceChildren(header,node('p','Evaluation · On going'));
   table(stageDialog,['Device','Criteria','Current status','Due date','Progress'],items.map(entry=>[
    entry.devices.join(' / '),entry.criteria,entry.body,entry.dueDate,entry.progress||'On going'
   ]));
   stageDialog.showModal();
  };
  cell.append(button);
 }
 return byTitle.size?cell:'';
}
function renderNpi(host){
 const query=norm($('query').value),sheetQuery=norm($('sheetQuery').value);
 const dhlQuery=norm($('dhlQuery').value).replace(/-/g,'');
 const ownerQuery=$('ownerQuery').value;
 const matchesOwner=ownerFilter(ownerQuery);
 const groups=groupSheets(records.filter(row=>row.customer===active),active);
 const evaluations=new Map();
 for(const entry of dailyRecords){
  if(entry.customer!==active||entry.state!=='On going'||entry.lots.length||!entry.title)continue;
  for(const rawDevice of entry.devices){
   const device=deviceGroup(rawDevice,active);
   if(!device)continue;
   const group=groups.find(item=>item.keys.has(device))||{keys:new Set([device]),rows:[]};
   if(!groups.includes(group))groups.push(group);
   if(!evaluations.has(group))evaluations.set(group,new Set());
   evaluations.get(group).add(entry);
  }
 }
 const visible=groups
  .map(group=>({...group,ownerDevices:group.keys.size?[...group.keys].sort():[...new Set(group.rows.map(row=>row.sheet))].sort(),ownerEvaluations:evaluations.get(group)||[]}))
  .filter(group=>matchesOwner(active,group.ownerDevices))
  .filter(group=>!query||[...group.keys].some(key=>key.includes(query))||
   group.rows.some(row=>norm(row.device).includes(query)||matchesLotQuery(row,query))||
   [...group.ownerEvaluations].some(entry=>entry.devices.some(device=>norm(device).includes(query))))
  .map(group=>({...group,
   rows:group.rows.filter(row=>(!sheetQuery||norm(row.sheet).includes(sheetQuery))&&
    (!dhlQuery||row.tracking.some(number=>norm(number).replace(/-/g,'').includes(dhlQuery)))),
   evaluations:dhlQuery?[]:[...group.ownerEvaluations].filter(entry=>!sheetQuery||norm(entry.title).includes(sheetQuery))
  }))
  .filter(group=>group.rows.length||group.evaluations.length);
 if(!visible.length){host.append(node('p','표시할 NPI 또는 Evaluation 항목이 없습니다.'));return;}
 table(host,['Device','Evaluation',...stages,'Owner'],visible.map(group=>[
  [...group.keys].sort().join(' / ')||'Device 미기재',
  evaluationCell(group.evaluations),
  ...stages.map(stage=>stageCell(group.rows.filter(row=>row.stage===stage),stage)),
  ownerButton(active,group.ownerDevices,()=>{if($('ownerQuery').value.trim())render();})
 ]));
 const unclassified=visible.flatMap(group=>group.rows.filter(row=>!row.stage));
 if(unclassified.length){
  const other=node('details');
  other.append(node('summary','Stage 미분류'));
  other.append(stageCell(unclassified,'Stage 미분류'));
  host.append(other);
 }
}
function qualEvidence(code,equipment){
 const byLot=new Map();
 const family=value=>code==='MTK'?norm(value).split('-')[0]:norm(value);
 for(const row of equipment){
  const id=family(row.lot);
  if(!byLot.has(id))byLot.set(id,[]);
  byLot.get(id).push(row);
 }
 const candidates=new Map();
 for(const row of records.filter(row=>row.customer===code)){
  const title=[row.sheet,row.purpose].join(' ').replace(/_/g,' ');
  if(!['Bump Qual/PCN','Assy Qual/PCN'].includes(row.stage)||!row.device||!/\bQUAL(?:IFICATION)?\b/i.test(title))continue;
  for(const id of row.ids){
   for(const exposure of byLot.get(family(id))||[]){
    if(!lotMatches(id,exposure.lot,code))continue;
    for(const machine of exposure.machines||[]){
     const process=operationCode(exposure.process),key=JSON.stringify([norm(row.device),process,machine,row.sheet,exposure.lot]);
     candidates.set(key,{key,device:row.device,process,machine,lot:exposure.lot,sheet:row.sheet});
    }
   }
  }
 }
 return [...candidates.values()];
}
function aiDevices(record){
 const values=record.devices?.length?record.devices:String(record.device||'').split(/[,;\r\n]+/);
 return values.map(devicePrefix).filter(Boolean);
}
function workbookFor(record){
 if(!aiWorkbooks.has(record.id)){
  const state={};
  aiWorkbooks.set(record.id,state);
  api().then(cloud=>cloud.loadDocument(record)).then(
   book=>{state.info=aiProcessInfo(book,AIBIComparison.sections);},
   error=>{state.error=error.message;}
  ).catch(error=>{state.error=error.message;}).finally(()=>{if(activeAi===record.id)render();});
 }
 return aiWorkbooks.get(record.id);
}
function renderMachines(host){
 const catalog=aiRecords.filter(r=>customer(r.customer)===active);
 const devices=[...new Set(catalog.flatMap(aiDevices))].sort();
 if(!devices.includes(activeDevice))activeDevice=devices[0]||'';
 $('devices').replaceChildren(...devices.map(device=>{
  const button=node('button',device);
  button.type='button';button.setAttribute('aria-pressed',String(device===activeDevice));
  button.onclick=()=>{activeDevice=device;activeAi='';render();};
  return button;
 }));
 $('devices').hidden=!devices.length;
 if(!activeDevice){if(aiReady)host.append(node('p','이 고객의 AI에서 확인된 Device가 없습니다.'));return;}
 const choices=catalog.filter(record=>aiDevices(record).includes(activeDevice));
 if(!choices.some(r=>r.id===activeAi))activeAi=choices[0].id;
 const record=choices.find(r=>r.id===activeAi),select=node('select');
 select.setAttribute('aria-label','AI 문서');
 select.replaceChildren(...choices.map(r=>new Option([r.number,'Rev '+r.revision,r.nickname].filter(Boolean).join(' · '),r.id)));
 select.value=activeAi;
 select.onchange=()=>{activeAi=select.value;render();};
 const toolbar=node('div');
 toolbar.className='npi-toolbar';
 const label=node('label','AI 문서');
 label.append(select);
 toolbar.append(label,link('AI 원본 보기','../ai-bi-comparison/document-view.html',{id:record.id}));
 host.append(toolbar);
 const {info,error}=workbookFor(record);
 if(!info){host.append(node('p',error?'AI 조회 실패 · '+error:'AI 공정 및 LD 불러오는 중…'));return;}
 const leads=new Set(info.leads);
 const aiLead=leadNumber(record.number.split('-')[2]);
 if(!leads.size&&aiLead)leads.add(aiLead);
 const catalogLeads=new Set(choices.map(r=>leadNumber(r.number.split('-')[2])).filter(Boolean));
 for(const ld of leads)catalogLeads.add(ld);
 host.append(node('p','AI LD · '+([...leads].join(', ')||'미확인')));
 const registeredSources=new Set(sheets.filter(sheet=>customer(sheet.customer)===active).flatMap(sheet=>(sheet.dedicated||[]).filter(row=>row.customer).map(row=>row.source)));
 const source=sheets.flatMap(sheet=>(sheet.dedicated||[]).flatMap(row=>{
  const alias=row.customer?null:machineSheetIdentity(row.source);
  if(customer(alias?.customer||sheet.customer)!==active||alias&&registeredSources.has(row.source))return [];
  return [alias?{...row,...alias}:row];
 }));
 const named=row=>String(row.device).split(/[,;/]+/).some(value=>devicePrefix(value)===activeDevice);
 const matchingSource=source.filter(row=>{
  const lead=row.lead||leadNumber(row.device);
  if(lead&&!leads.has(lead))return false;
  if(!lead&&catalogLeads.size!==1)return false;
  return named(row)||Boolean(lead&&/^\s*\d+\s*LD\s*$/i.test(row.device));
 });
 const current=matchingSource.filter(row=>row.qualTools||!matchingSource.some(other=>other.qualTools&&
  other.fields.Process===row.fields.Process&&other.fields.Stage===row.fields.Stage&&other.fields['Oper Code']===row.fields['Oper Code']));
 const fullDevices=new Set((record.devices||[]).map(norm));
 const observed=sheets.filter(sheet=>customer(sheet.customer)===active).flatMap(sheet=>sheet.qualEvidence||[])
  .filter(r=>devicePrefix(r.device)===activeDevice&&(catalogLeads.size===1||fullDevices.has(norm(r.device))));
 const operationRows=info.operations.map(item=>({...item,registrations:[],evidence:[]}));
 const processRow=(code,name)=>{
  const existing=operationRows.find(item=>code?item.code===code:!item.code&&item.name===name);
  if(existing)return existing;
  const row={code,name,registrations:[],evidence:[]};
  operationRows.push(row);
  return row;
 };
 for(const row of current){
  const raw=String(row.fields['Oper Code']||''),pkg=norm(record.number.split('-')[1]);
  const packageLine=raw.split(/\r?\n/).find(line=>pkg&&norm(line).includes('FOR'+pkg));
  const codes=(packageLine||raw).match(/\b(?:[A-Z]?\d{1,4}[A-Z]?)\b/gi)?.map(operationCode)||[];
  const matching=codes.find(code=>info.operations.some(item=>item.code===code))||codes[0]||'';
  processRow(matching,row.fields.Process).registrations.push(row);
 }
 for(const row of observed)processRow(row.process,'Commonality').evidence.push(row);
 host.append(node('h2','공정별 지정 장비'));
 if(!current.length)host.append(node('p','연결된 Excel 장비가 없습니다. Excel Sheet의 Device와 LD를 확인하세요.'));
 const join=values=>[...new Set(values.filter(Boolean))].join(', ');
 const expansionKey=e=>JSON.stringify([e.announced,e.number,e.level,e.number?'':e.slot]);
 const columns=new Map(operationRows.flatMap(item=>item.registrations.flatMap(r=>expansionsFor(r).map(e=>[expansionKey(e),e]))));
 if(!columns.size)columns.set('',{status:''});
 const keys=[...columns.keys()];
 const header=[...columns.values()].flatMap(e=>['Machine/Model',[e.announced,e.number?'Exp#'+e.number:'TBD',e.level?'LV'+e.level:''].filter(Boolean).join(' · ')]);
 const grid=table(host,['Process','Stage','Machine/Model','Oper Code','Qual Tool',...header],operationRows.flatMap(item=>{
  const events=item.registrations.flatMap(r=>r.expansions||[]);
  const approved=new Set(events.filter(e=>e.status==='Approved').flatMap(e=>e.tools));
  const awaitingApproval=new Set(events.filter(e=>e.status!=='Approved').flatMap(e=>e.tools));
  const qualified=item.evidence.map(r=>r.machine).filter(tool=>approved.has(norm(tool))||!awaitingApproval.has(norm(tool)));
  return (item.registrations.length?item.registrations:[null]).map(row=>{
   const history=row?expansionsFor(row):[];
   return [item.name,row?.fields.Stage,row?.fields['Machine/Model'],item.code,
    join([...(row?.qualTools||toolsIn(row?.fields['Qual Tool'])),...qualified]),
    ...keys.flatMap(key=>{const event=history.find(e=>expansionKey(e)===key);return [event?.model,event?.tools.join(', ')];})];
  });
 }));
 grid.parentElement.classList.add('machine-excel');
 if(keys.length){
  const status=grid.createTFoot().insertRow();
  const label=status.insertCell();label.colSpan=5;label.textContent='Status';
  for(const event of columns.values()){
   status.insertCell();
   status.insertCell().textContent=[event.date,event.status].filter(Boolean).join(' · ');
  }
 }
 host.append(node('h2','Tool Expansion PCN 이력'));
 const historyRows=operationRows.flatMap(item=>item.registrations.flatMap(row=>expansionsFor(row).map(event=>({item,event}))));
 if(historyRows.length)table(host,['공정','장비 #','Machine / Model','Announce date','Expansion','PCN Level','Status','Status date','변경 이력'],historyRows.map(({item,event:e})=>{
  const status=node('div'),badge=node('span',e.status);
  badge.className='machine-status';badge.dataset.status=e.status;
  status.append(badge);
  if(['Planned','On going'].includes(e.status)){
   status.append(link('Daily Tracker','../daily-tracker/',{qaTitle:activeDevice}));
   status.append(link('NPI Status','../npi-status/',{qaCustomer:active,qaDevice:activeDevice}));
  }
  return [[item.code,item.name].filter(Boolean).join(' · '),e.tools.join(', '),e.model,e.announced,e.number?'Exp #'+e.number:'TBD',e.level?'Level '+e.level:'',
   status,e.date,e.history.map(h=>[h.date,h.note||h.status,(h.tools||[]).join(', ')].filter(Boolean).join(' · ')).join(' / ')];
 }));
 else host.append(node('p','등록된 Expansion PCN 이력이 없습니다.'));
 const previous=current.filter(r=>r.previousQual?.length);
 if(previous.length){
  const details=node('details');details.append(node('summary','이전 Qual Tool'));
  table(details,['공정 코드','공정 이름','장비 #'],previous.map(r=>[r.fields['Oper Code'],r.fields.Process,r.previousQual.join(', ')]));host.append(details);
 }
 if(observed.length){
  const details=node('details');details.append(node('summary','Qual Lot 등록 근거'));
  table(details,['Device','공정 코드','장비 #','Lot','NPI Sheet'],observed.map(r=>[
   r.device,r.process,r.machine,r.lot,link(r.sheet,'../npi-status/',{qaCustomer:active,qaLot:r.lot})
  ]));host.append(details);
 }
}
function render(){
 if(worker)return;
 const customers=machineView?[...new Set(aiRecords.map(r=>customer(r.customer)))].filter(Boolean).sort():
  [...new Set([...standard,...sheets.map(s=>customer(s.customer)).filter(Boolean)])];
 if(machineView&&customers.length&&!customers.includes(active)){active=customers[0];activeDevice='';activeAi='';}
 $('customers').replaceChildren(...customers.map(code=>{
  const button=node('button',code);
  button.type='button';button.setAttribute('aria-pressed',String(code===active));
  button.onclick=()=>{active=code;activeDevice='';activeAi='';equipment=[];render();if(machineView)loadEquipment();};
  return button;
 }));
 const host=$('results');host.replaceChildren();
 if(machineView)renderMachines(host);else renderNpi(host);
}
async function loadEquipment(){
 const request=++equipmentRequest, code=active;
 $('status').textContent=code+' 장비 이력 조회 중…';
 try{
  const store=await import('../../shared/equipment-store.js?v=20261203-customer-query');
  const result=await store.loadCustomer(code,true);
  if(request!==equipmentRequest)return;
  equipment=result.records;
  const found=qualEvidence(code,equipment);
  if(found.length)await saveQualEvidence(code,found);
  if(request!==equipmentRequest)return;
  $('status').textContent=result.error||code+' 장비 이력 조회 완료';
  render();
 }catch(error){if(request===equipmentRequest)$('status').textContent=error.message;}
}
async function saveQualEvidence(code,found){
 const hasNew=items=>{
  const prior=new Set(items.filter(s=>customer(s.customer)===code).flatMap(s=>s.qualEvidence||[]).map(r=>r.key));
  return found.some(r=>!prior.has(r.key));
 };
 if(!hasNew(sheets))return;
 const save=async()=>{
  const cloud=await api(),latest=await cloud.loadNPI();
  if(!hasNew(latest)){sheets=latest;currentRecords();return;}
  const next=merge(latest,[{customer:code,purpose:evidencePurpose,records:[],qualEvidence:found}]);
  await cloud.saveNPI(next);
  sheets=next;currentRecords();
  await QAReportCache.write(cacheKey,next).catch(console.warn);
 };
 if(navigator.locks)await navigator.locks.request('npi-workflow-save',save);else await save();
}
async function loadMachineAi(){
 $('aiStatus').textContent='등록된 AI를 불러오는 중…';
 try{
  const latest=new Map();
  for(const record of await (await api()).rows('aibiDocuments')){
   if(norm(record.kind)!=='AI'||!record.customer||!aiDevices(record).length)continue;
   const id=JSON.stringify([customer(record.customer),norm(record.number)]),prior=latest.get(id);
   if(!prior||QACatalog.compareRev(record.revision,prior.revision)>0||
      (record.revision===prior.revision&&String(record.updatedAtText)>String(prior.updatedAtText)))latest.set(id,record);
  }
  aiRecords=[...latest.values()].sort((a,b)=>a.number.localeCompare(b.number));
  aiReady=true;
  $('aiStatus').textContent=aiRecords.length?'':'등록된 AI가 없습니다.';
  render();
 }catch(error){$('aiStatus').textContent='AI 조회 실패 · '+error.message;}
}
function merge(...sets){
 const map=new Map();
 for(const sheet of sets.flat()){
  const id=JSON.stringify([customer(sheet.customer),sheet.purpose]);
  const old=map.get(id);
  if(old?.dedicated&&sheet.dedicated)map.set(id,{...sheet,dedicated:mergeMachineRows(old.dedicated,sheet.dedicated)});
  else if(old?.qualEvidence&&sheet.qualEvidence){
   map.set(id,{...sheet,qualEvidence:[...new Map([...old.qualEvidence,...sheet.qualEvidence].map(r=>[r.key,r])).values()]});
  }else map.set(id,sheet);
 }
 return [...map.values()];
}
function currentRecords(){
 records=normalizeSheets(sheets.map(sheet=>!sheet.layoutVersion&&sheet.rows?.length
  ? {...sheet,records:NpiCore.parse(sheet.rows,sheet.purpose,sheet.customer).records}
  : sheet));
}
function workbookLayout(sheet){
 if(!sheet['!ref'])return null;
 const range=XLSX.utils.decode_range(sheet['!ref']);
 const cells=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false,blankrows:true});
 const point=cell=>({r:cell.r-range.s.r,c:cell.c-range.s.c});
 const merges=(sheet['!merges']||[]).map(merge=>({s:point(merge.s),e:point(merge.e)}));
 const widths=(sheet['!cols']||[]).slice(range.s.c,range.e.c+1).map(col=>col?.wpx||0);
 const heights=(sheet['!rows']||[]).slice(range.s.r,range.e.r+1).map(row=>row?.hpx||0);
 const fills={};
 for(const [address,cell] of Object.entries(sheet)){
  const color=cell?.s?.fgColor?.rgb;
  if(address.startsWith('!')||!color||cell.s.patternType!=='solid')continue;
  const {r,c}=point(XLSX.utils.decode_cell(address));
  fills[r+':'+c]=color.slice(-6);
 }
 return {cells,merges,widths,heights,fills};
}
async function ingestFiles(files,{dedicatedOnly=false,sourceDigest=''}={}){
 if(busy)throw Error('NPI 저장 중입니다.');
 busy=true;
 try{
  const imported=[];
  for(const file of files){
   const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true,cellStyles:true});
   const dedicated=parseMachineWorkbook(wb,XLSX);
   if(dedicated.length){
    const prefix=/^([A-Z0-9]+)(?=[ _-])/i.exec(file.name)?.[1];
    const code=dedicatedOnly?'MTK':prefix&&(!machineView||aiRecords.some(r=>customer(r.customer)===customer(prefix)))?prefix:active;
    const groups=new Map();
    for(const row of dedicated)add(groups,customer(row.customer||code),row);
    for(const [group,rows] of groups){
     imported.push({customer:group,purpose:machinePurpose,records:[],dedicated:rows,file:file.name,...(sourceDigest?{sourceDigest}:{})});
    }
    continue;
   }
   if(machineView||dedicatedOnly)throw Error('Process / Oper Code / Qual Tool 열이 있는 지정 장비표를 첨부하세요.');
   const matrices=wb.SheetNames.map(name=>XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,defval:null}));
   const code=customer(/^(MNT|MTK|PRD|AST|ION|BDR)\s+NPI\b/i.exec(file.name)?.[1]||NpiCore.inferCustomer(matrices,file.name).code);
   if(!code)throw Error(file.name+'의 고객을 판별할 수 없습니다.');
   const parsed=wb.SheetNames.map((name,i)=>({...NpiCore.parse(matrices[i],name,code),file:file.name,layout:workbookLayout(wb.Sheets[name]),layoutVersion:3}));
   if(!parsed.some(sheet=>sheet.records.length))throw Error(file.name+'에 Lot 표가 없습니다.');
   imported.push(...parsed);
  }
  const save=async()=>{
   const cloud=await api();
   const latest=await cloud.loadNPI();
   if(sourceDigest&&imported.every(incoming=>latest.some(s=>s.purpose===machinePurpose&&customer(s.customer)===incoming.customer&&s.sourceDigest===sourceDigest&&s.file===incoming.file))){
    sheets=latest;
    return false;
   }
   const next=merge(latest,imported);
   await cloud.saveNPI(next);
   sheets=next;
   await QAReportCache.write(cacheKey,next).catch(console.warn);
   return true;
  };
  const saved=navigator.locks?await navigator.locks.request('npi-workflow-save',save):await save();
  if(!saved)return {unchanged:true};
  if(!worker){
   active=customer(imported[0].customer);currentRecords();render();if(machineView)loadEquipment();
  }
  $('status').textContent=files.length+'개 파일 반영 완료';
 }finally{busy=false;}
}
for(const id of ['query','sheetQuery','dhlQuery','ownerQuery'])if($(id))$(id).oninput=render;
if(machineView&&!worker)$('machineDownload').onclick=async()=>{
 const button=$('machineDownload'),status=$('aiStatus');
 button.disabled=true;
 status.textContent='최신 Excel과 AI 고객 시트를 확인하는 중…';
 try{
  const [original,cloud,{revisedWorkbook}]=await Promise.all([
   QAAutoMail.dedicatedWorkbook(),api(),import('../dedicated-machine-list/machine-revision.js?v=20261208')
  ]);
  const catalog=new Map();
  for(const record of aiRecords){
   const code=customer(record.customer);
   if(/^[A-Z0-9-]{1,31}$/.test(code))add(catalog,code,{record,prefixes:aiDevices(record)});
  }
  const {added,blob}=await revisedWorkbook(original.bytes,catalog,cloud.loadDocument,AIBIComparison.sections);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'2-digit',month:'2-digit',day:'2-digit'});
  const parts=Object.fromEntries(today.formatToParts(new Date()).map(p=>[p.type,p.value]));
  const date=[original.name.match(/_(\d{6})\.xlsx$/i)[1],parts.year+parts.month+parts.day].sort().at(-1);
  const url=URL.createObjectURL(blob),link=node('a');
  link.href=url;link.download='MTK 지정 장비 등록_'+date+'.xlsx';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  status.textContent=added.length?'추가한 고객 시트 · '+added.join(', '):'모든 AI 고객 시트가 이미 있습니다. 최신 Excel을 다운로드했습니다.';
 }catch(error){status.textContent='개정본 다운로드 실패 · '+error.message;}
 finally{button.disabled=false;}
};
if(machineView)QAAutoMail.start('dedicated',()=>initialized&&!busy,(file,item)=>ingestFiles([file],{dedicatedOnly:true,sourceDigest:item.hash+':bosten-v2'}));
else QAAutoMail.start('npi',()=>initialized&&!busy,file=>ingestFiles([file]));
try{
 const cached=await QAReportCache.read(cacheKey);
 let legacy=[];
 try{legacy=JSON.parse(localStorage.getItem('qa-npi-sheets-v1')||'[]');}catch{}
 sheets=merge(legacy,cached||[]);
 if(!worker){
  currentRecords();render();
  const cloud=await api();
  sheets=await cloud.loadNPI();
  await QAReportCache.write(cacheKey,sheets).catch(console.warn);
  currentRecords();render();
  $('status').textContent='NPI 이력 조회 완료';
  if(!machineView){
   loadDailyLinks(cloud).catch(error=>console.warn('Daily Tracker',error.message));
   const [rel,overrides]=await Promise.all([
    cloud.rows('relScheduleRaw'),
    cloud.rows('relScheduleStatus').catch(()=>[])
   ]);
   const items=new Map(overrides.filter(row=>row.kind==='item').map(row=>[row.dedupeKey||row.id,row.manualDone]));
   const resolved=rel.map(row=>items.has(row.dedupeKey)?{...row,manualDone:items.get(row.dedupeKey)}:row);
   for(const report of overrides.filter(row=>row.kind==='report'&&NPIReliability.isFinal(row.label))){
    const base=rel.find(row=>row.sourceFileName===report.fileName&&row.sheetName===report.sheetName);
    if(base)resolved.push({...base,relItem:report.label,status:report.approval,manualDone:undefined});
   }
   plans=NPIReliability.index(resolved);render();
  }
 }
}catch(error){$('status').textContent='조회 실패 · '+error.message;}
finally{
 initialized=true;
 if(machineView&&!worker){
  await loadMachineAi();
  $('machineDownload').disabled=!aiRecords.length;
  if(aiRecords.length)loadEquipment();
 }
}
