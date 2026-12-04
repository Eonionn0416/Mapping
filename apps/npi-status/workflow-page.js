import {norm,customer,stages,normalizeSheets,families,dedicatedRows} from './workflow.js?v=2';

const $=id=>document.getElementById(id);
const machineView=document.querySelector('main').dataset.view==='machines';
const worker=new URLSearchParams(location.search).has('qaImportWorker');
const url=new URLSearchParams(location.search);
const cacheKey='npi-workflow-v2';
const standard=['MTK','MNT','PRD','BDR','ION'];
const api=()=>import('../../shared/qa-cloud.js?v=20261204-npi-reset');
const pausedKey='qa-npi-import-paused';
let sheets=[], records=[], active=customer(url.get('qaCustomer'))||'MTK', plans=[], equipment=[], busy=false, initialized=false;
let equipmentRequest=0;
$('query').value=url.get('qaLot')||url.get('qaDevice')||'';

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
function selectedRows(){
 const query=norm($('query').value);
 return records.filter(r=>r.customer===active&&(!query||norm(r.device).includes(query)||r.ids.some(id=>id.includes(query))));
}
function relLinks(row){
 if(!['Bump Qual/PCN','Assy Qual/PCN','Assy Pre-MP'].includes(row.stage))return '';
 const area=node('div'),matched=new Map();
 for(const id of row.ids){
  const result=NPIReliability.resolve(id,row.customer,plans);
  for(const rel of result.relNos)matched.set(rel,{id,status:result.status});
 }
 for(const [rel,{id,status}] of matched){
  area.append(link(rel+' · '+status,'../rel-schedule-alert/',{qaLot:id,qaRecord:rel}),node('br'));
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
function showStage(rows,stage){
 if(!stageDialog){
  stageDialog=node('dialog');
  stageDialog.className='npi-stage-dialog';
  stageDialog.setAttribute('aria-labelledby','npi-stage-dialog-title');
  document.body.append(stageDialog);
 }
 const header=node('header');
 const title=node('h2',stage);
 title.id='npi-stage-dialog-title';
 const close=node('button','닫기');
 close.type='button';
 close.onclick=()=>stageDialog.close();
 header.append(title,close);
 stageDialog.replaceChildren(header,node('p',stageSummary(rows)));
 table(stageDialog,['Sheet name','Device','Lot','Wafer Run / Marking','Qty','DHL / 배송','REL','원본'],rows.map(row=>[
  row.sheet,row.device,row.lot,stageIdentifiers(row),
  row.qty==null?'':fmt(row.qty)+' '+row.unit,shipment(row),relLinks(row),detail(row.fields)
 ]));
 stageDialog.showModal();
}
function stageCell(rows,stage){
 if(!rows.length)return '';
 const button=node('button',stageSummary(rows));
 button.type='button';
 button.className='npi-stage-button';
 button.setAttribute('aria-haspopup','dialog');
 button.setAttribute('aria-label',stage+' 상세 · '+button.textContent);
 button.onclick=()=>showStage(rows,stage);
 return button;
}
function renderNpi(host){
 const query=norm($('query').value);
 const linked=families(records.filter(row=>row.customer===active));
 const grouped=new Map();
 for(const group of linked){
  if(query&&!group.rows.some(row=>norm(row.device).includes(query)||row.ids.some(id=>id.includes(query))))continue;
  const id=norm(group.device)||group.rows[0].sheet;
  if(!grouped.has(id))grouped.set(id,[]);
  grouped.get(id).push(...group.rows);
 }
 if(!grouped.size){host.append(node('p','표시할 NPI Lot이 없습니다.'));return;}
 const rows=[...grouped.values()].sort((a,b)=>a[0].device.localeCompare(b[0].device));
 table(host,['Sheet name',...stages],rows.map(group=>{
  const names=node('div');
  names.className='npi-sheet-names';
  for(const sheet of new Set(group.map(row=>row.sheet)))names.append(node('div',sheet));
  return [names,...stages.map(stage=>stageCell(group.filter(row=>row.stage===stage),stage))];
 }));
 const unclassified=rows.flat().filter(row=>!row.stage);
 if(unclassified.length){
  const other=node('details');
  other.append(node('summary','Stage 미분류 · '+unclassified.length+'건'));
  table(other,['Sheet name','Device','Lot / Wafer Run','Qty','DHL','원본'],unclassified.map(row=>[
   row.sheet,row.device,row.ids.join(' / '),fmt(row.qty),shipment(row),detail(row.fields)
  ]));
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
 const query=norm($('query').value);
 const originals=sheets.filter(sheet=>customer(sheet.customer)===active).flatMap(sheet=>sheet.dedicated||[])
  .filter(r=>!query||norm(r.device).includes(query));
 host.append(node('h2','기존 지정 장비'));
 const columns=['Process','Stage','Machine/Model','Oper Code','Qual Tool'];
 if(originals.length)table(host,['Device',...columns,'Expansion Tool'],originals.map(r=>[
  r.device,...columns.map(col=>r.fields[col]),expansionCell(r.fields)
 ]));
 else host.append(node('p','첨부된 지정 장비표가 없습니다.'));
 const byLot=new Map();
 for(const row of equipment){
  const id=norm(row.lot);
  if(!byLot.has(id))byLot.set(id,[]);
  byLot.get(id).push(row);
 }
 const candidates=new Map();
 for(const row of selectedRows()){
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
 host.append(node('h2','Qual / PCN Lot에서 확인한 장비'));
 if(!candidates.size)host.append(node('p','같은 고객의 Lot·Wafer Run으로 연결된 장비 이력이 없습니다.'));
 else table(host,['Device','공정 코드','장비 #','근거 Lot','NPI Sheet'],Array.from(candidates.values(),entry=>[
  entry.row.device,entry.process,entry.machine,[...entry.lots].join(', '),entry.row.sheet
 ]));
}
function render(){
 if(worker)return;
 const customers=[...new Set([...standard,...sheets.map(s=>customer(s.customer)).filter(Boolean)])];
 $('customers').replaceChildren(...customers.map(code=>{
  const button=node('button',code);
  button.type='button';button.setAttribute('aria-pressed',String(code===active));
  button.onclick=()=>{active=code;equipment=[];render();if(machineView)loadEquipment();};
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
async function ingestFiles(files){
 if(busy)throw Error('NPI 저장 중입니다.');
 busy=true;
 try{
  const imported=[];
  for(const file of files){
   const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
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
   const parsed=wb.SheetNames.map((name,i)=>({...NpiCore.parse(matrices[i],name,code),file:file.name,layoutVersion:2}));
   if(!parsed.some(sheet=>sheet.records.length))throw Error(file.name+'에 Lot 표가 없습니다.');
   imported.push(...parsed);
  }
  const save=async()=>{
   if(worker&&localStorage.getItem(pausedKey)==='1')throw Error('NPI 자동 가져오기가 일시 중지되었습니다.');
   const cloud=await api();
   const latest=await cloud.loadNPI();
   const next=merge(latest,imported);
   await cloud.saveNPI(next);
   sheets=next;
   await QAReportCache.write(cacheKey,next).catch(console.warn);
  };
  if(navigator.locks)await navigator.locks.request('npi-workflow-save',save);else await save();
  if(!worker){
   if(imported.some(sheet=>!sheet.dedicated))localStorage.removeItem(pausedKey);
   active=customer(imported[0].customer);currentRecords();render();if(machineView)loadEquipment();
  }
  $('status').textContent=files.length+'개 파일 반영 완료';
 }finally{busy=false;}
}
$('file').disabled=true;
$('file').onchange=async event=>{
 try{await ingestFiles([...event.target.files]);}catch(error){$('status').textContent='가져오기 실패 · '+error.message;}
 finally{event.target.value='';}
};
$('query').oninput=render;
if($('resetNpi'))$('resetNpi').onclick=async()=>{
 if(busy||!confirm('모든 고객의 NPI 이력을 이 브라우저와 Firestore에서 삭제할까요? 기존 지정 장비표는 유지됩니다. 삭제 후 새 NPI Excel을 첨부할 때까지 이 브라우저의 NPI 자동 가져오기가 일시 중지됩니다.'))return;
 busy=true;$('resetNpi').disabled=true;$('file').disabled=true;
 $('status').textContent='NPI 이력 초기화 중…';
 const reset=async()=>{
  const cloud=await api();
  const versions=await cloud.rows('npiVersions');
  const latest=await cloud.loadNPI();
  const dedicated=latest.filter(sheet=>sheet.dedicated?.length);
  const keep=await cloud.saveNPI(dedicated);
  localStorage.setItem(pausedKey,'1');
  localStorage.removeItem('qa-npi-sheets-v1');
  sheets=dedicated;currentRecords();render();
  const outcomes=await Promise.allSettled([
   QAReportCache.write(cacheKey,dedicated),
   cloud.deleteNPI({keep,versions})
  ]);
  const failure=outcomes.find(result=>result.status==='rejected');
  if(failure)throw failure.reason;
 };
 try{
  if(navigator.locks)await navigator.locks.request('npi-workflow-save',reset);else await reset();
  $('status').textContent='NPI 초기화 완료 · 새 Excel을 첨부하면 자동 가져오기가 재개됩니다.';
 }catch(error){$('status').textContent='NPI 초기화 일부 또는 전체 실패 · '+error.message;}
 finally{busy=false;$('resetNpi').disabled=false;$('file').disabled=false;}
};
QAAutoMail.start('npi',()=>initialized&&!busy&&localStorage.getItem(pausedKey)!=='1',file=>ingestFiles([file]));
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
finally{initialized=true;$('file').disabled=false;if($('resetNpi'))$('resetNpi').disabled=false;if(machineView)loadEquipment();}
