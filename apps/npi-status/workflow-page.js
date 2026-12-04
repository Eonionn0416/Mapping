import {norm,customer,stages,normalizeSheets,groupSheets,deviceGroup,dedicatedRows} from './workflow.js?v=5';
import {mtkLotsMatch} from '../../shared/mtk-lot.js?v=20261204-npi';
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
 const unique=new Map();
 for(const row of rows)unique.set(norm(row.lot)+'|'+row.unit,row);
 const counts=new Map();
 for(const row of unique.values())if(row.qty!=null)counts.set(row.unit,(counts.get(row.unit)||0)+row.qty);
 return unique.size?unique.size+' Lot · In '+([...counts].map(([unit,qty])=>fmt(qty)+' '+unit).join(' / ')||'—'):'—';
}
function stageIdentifiers(row){
 const markings=Object.entries(row.fields||{}).filter(([name])=>/marking/i.test(name)).map(([,value])=>String(value));
 return [...new Set([...row.ids.filter(id=>id!==norm(row.lot)),...markings])].join(' / ');
}
let stageDialog;
function renderWorkbookTable(host,source){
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
 matrix.forEach((row,r)=>{
  const tr=body.insertRow();
  const originalHeight=source.layout?.heights?.[r];
  if(originalHeight)tr.style.height=originalHeight+'px';
  for(let c=0;c<width;c++){
   const id=r+':'+c;
   if(covered.has(id))continue;
   const cell=tr.insertCell(),span=anchors.get(id);
   cell.textContent=row[c]??'';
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
 renderWorkbookTable(stageDialog,source);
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
  const button=node('button');
  button.type='button';button.className='npi-stage-button npi-evaluation-button';
  button.setAttribute('aria-haspopup','dialog');
  const badge=node('span',active);
  badge.className='npi-evaluation-customer';
  button.append(badge,node('span',title));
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
   table(stageDialog,['Device','Criteria','Current status','Progress'],items.map(entry=>[
    entry.devices.join(' / '),entry.criteria,entry.body,entry.progress||'On going'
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
  .filter(group=>!query||[...group.keys].some(key=>key.includes(query))||
   group.rows.some(row=>norm(row.device).includes(query)||matchesLotQuery(row,query))||
   [...(evaluations.get(group)||[])].some(entry=>entry.devices.some(device=>norm(device).includes(query))))
  .map(group=>({...group,
   rows:group.rows.filter(row=>(!sheetQuery||norm(row.sheet).includes(sheetQuery))&&
    (!dhlQuery||row.tracking.some(number=>norm(number).replace(/-/g,'').includes(dhlQuery)))),
   evaluations:dhlQuery?[]:[...(evaluations.get(group)||[])].filter(entry=>!sheetQuery||norm(entry.title).includes(sheetQuery))
  }))
  .filter(group=>group.rows.length||group.evaluations.length);
 if(!visible.length){host.append(node('p','표시할 NPI 또는 Evaluation 항목이 없습니다.'));return;}
 table(host,['Device','Evaluation',...stages],visible.map(group=>[
  [...group.keys].sort().join(' / ')||'Device 미기재',
  evaluationCell(group.evaluations),
  ...stages.map(stage=>stageCell(group.rows.filter(row=>row.stage===stage),stage))
 ]));
 const unclassified=visible.flatMap(group=>group.rows.filter(row=>!row.stage));
 if(unclassified.length){
  const other=node('details');
  other.append(node('summary','Stage 미분류'));
  other.append(stageCell(unclassified,'Stage 미분류'));
  host.append(other);
 }
}
function expansionCell(fields){
 const entries=Object.entries(fields);
 const qualIndex=entries.findIndex(([name])=>name==='Qual Tool');
 if(qualIndex<0)return '';
 const tools=new Set();
 for(const [name,value] of entries.slice(qualIndex+1)){
  if(/^Checklist/i.test(name))continue;
  const text=String(value??'').toUpperCase().replace(/\b\d{2,4}[./-]\d{1,2}[./-]\d{1,2}\b/g,' ');
  for(const tool of text.match(/\b(?:[A-Z]+\/[A-Z]+|[A-Z]{2,})\d{2,}[A-Z]?\b/g)||[])tools.add(tool);
 }
 return [...tools].join(', ');
}
function renderMachines(host){
 const originals=sheets.filter(sheet=>customer(sheet.customer)===active).flatMap(sheet=>sheet.dedicated||[]);
 const deviceKey=value=>deviceGroup(value,active);
 const byLot=new Map();
 for(const row of equipment){
  const id=norm(row.lot);
  if(!byLot.has(id))byLot.set(id,[]);
  byLot.get(id).push(row);
 }
 const candidates=new Map();
 for(const row of records.filter(row=>row.customer===active)){
  if(!['Bump Qual/PCN','Assy Qual/PCN'].includes(row.stage)||!row.device)continue;
  for(const id of row.ids){
   for(const exposure of byLot.get(id)||[]){
    for(const machine of exposure.machines||[]){
     const key=JSON.stringify([norm(row.device),exposure.process,machine]);
     if(!candidates.has(key))candidates.set(key,{row,process:exposure.process,machine,lots:new Set()});
     candidates.get(key).lots.add(exposure.lot);
    }
   }
  }
 }
 const evidence=[...candidates.values()];
 const devices=[...new Set([...originals.map(row=>deviceKey(row.device)),...evidence.map(entry=>deviceKey(entry.row.device))])].filter(Boolean).sort();
 if(!devices.includes(activeDevice))activeDevice=devices[0]||'';
 $('devices').replaceChildren(...devices.map(device=>{
  const button=node('button',device);
  button.type='button';button.setAttribute('aria-pressed',String(device===activeDevice));
  button.onclick=()=>{activeDevice=device;render();};
  return button;
 }));
 $('devices').hidden=!devices.length;
 if(!activeDevice){host.append(node('p','이 고객의 지정 장비 또는 연결된 장비 이력이 없습니다.'));return;}
 const current=originals.filter(row=>deviceKey(row.device)===activeDevice);
 const observed=evidence.filter(entry=>deviceKey(entry.row.device)===activeDevice);
 host.append(node('h2','기존 지정 장비'));
 const columns=['Process','Stage','Machine/Model','Oper Code','Qual Tool'];
 if(current.length)table(host,['Device',...columns,'Expansion Tool'],current.map(r=>[
  r.device,...columns.map(col=>r.fields[col]),expansionCell(r.fields)
 ]));
 else host.append(node('p','첨부된 지정 장비표에 이 Device가 없습니다.'));
 host.append(node('h2','Qual / PCN Lot에서 확인한 장비'));
 if(!observed.length)host.append(node('p','이 Device의 Lot·Wafer Run으로 연결된 장비 이력이 없습니다.'));
 else table(host,['Device','공정 코드','장비 #','근거 Lot','NPI Sheet'],observed.map(entry=>[
  entry.row.device,entry.process,entry.machine,[...entry.lots].join(', '),entry.row.sheet
 ]));
}
function render(){
 if(worker)return;
 const customers=[...new Set([...standard,...sheets.map(s=>customer(s.customer)).filter(Boolean)])];
 $('customers').replaceChildren(...customers.map(code=>{
  const button=node('button',code);
  button.type='button';button.setAttribute('aria-pressed',String(code===active));
  button.onclick=()=>{active=code;activeDevice='';equipment=[];render();if(machineView)loadEquipment();};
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
  $('status').textContent=result.error||code+' 장비 이력 조회 완료';
  render();
 }catch(error){if(request===equipmentRequest)$('status').textContent=error.message;}
}
function merge(...sets){
 const map=new Map();
 for(const sheet of sets.flat()){
  const id=JSON.stringify([customer(sheet.customer),sheet.purpose]);
  map.set(id,sheet);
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
async function ingestFiles(files){
 if(busy)throw Error('NPI 저장 중입니다.');
 busy=true;
 try{
  const imported=[];
  for(const file of files){
   const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true,cellStyles:true});
   const dedicated=dedicatedRows(wb,XLSX);
   if(dedicated.length){
    const code=/^(MNT|MTK|PRD|AST|ION|BDR)\b/i.exec(file.name)?.[1]||'MTK';
    imported.push({customer:customer(code),purpose:'Dedicated Machine List',records:[],dedicated,file:file.name});
    continue;
   }
   if(machineView)throw Error('Process / Oper Code / Qual Tool 열이 있는 지정 장비표를 첨부하세요.');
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
   const next=merge(latest,imported);
   await cloud.saveNPI(next);
   sheets=next;
   await QAReportCache.write(cacheKey,next).catch(console.warn);
  };
  if(navigator.locks)await navigator.locks.request('npi-workflow-save',save);else await save();
  if(!worker){
   active=customer(imported[0].customer);currentRecords();render();if(machineView)loadEquipment();
  }
  $('status').textContent=files.length+'개 파일 반영 완료';
 }finally{busy=false;}
}
for(const id of ['query','sheetQuery','dhlQuery'])if($(id))$(id).oninput=render;
QAAutoMail.start('npi',()=>initialized&&!busy,file=>ingestFiles([file]));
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
finally{initialized=true;if(machineView)loadEquipment();}
