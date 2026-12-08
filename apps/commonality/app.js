import {history} from '../../shared/report-history.js?v=20261203-fast-progress';
import {episodes,dateOf} from '../mes-hold/core.js';
import {mtkLotFamily,mtkLotsMatch} from '../../shared/mtk-lot.js';
import {lotNeighbors} from './lot-neighbors.js?v=20261203';
import {mergeSandiskRows,sandiskCustomer} from './sandisk-merge.js?v=20261203';
import {load as loadSan,ingest as ingestSan} from '../cycle-lot/data.js?v=20261203-fast-progress';
import * as C from '../../shared/equipment-core.js?v=120';
import * as Store from '../../shared/equipment-store.js?v=20261203-customer-query';
import {loadYields} from './yield-sources.js?v=20261203-fast-progress';
import {devicePrefix,operationCode,toolsIn} from '../dedicated-machine-list/machine-core.js?v=20261208-revision';
const $=id=>document.getElementById(id),esc=Store.esc,fmt=v=>v==null?'—':typeof v==='number'?v.toLocaleString(undefined,{maximumFractionDigits:4}):String(v);let equipment=[],yieldRecords=[],busy=false;
const table=(headers,rows,cellContent=(value)=>esc(fmt(value)))=>'<div class="wrap"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map((r,i)=>'<tr>'+r.map((v,j)=>'<td>'+cellContent(v,i,j)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
async function ingest(file){
 await ensureCycle();
 if(busy)throw Error('조회 중입니다. 잠시 후 다시 시도하세요.');
 busy=true;
 try{
  if(/^Sandisk_Cycle_Time REPORT_/i.test(file.name)){await ingestSan(file);await refreshSan()}else if(/^ASSY_CT_START_/i.test(file.name))await importCycle(file);else await Store.ingest(file);
  loaded=false;lookupData=null;refreshTrendTabs();if(activeSheet!=='Commonality')renderTrendSheet();
  $('status').textContent='가져오기 완료 · 검색하면 반영됩니다.';
 }finally{busy=false;}
}
$('file').onchange=async e=>{for(const f of e.target.files)try{await ingest(f);}catch(err){$('status').textContent='가져오기 실패: '+err.message;}e.target.value='';};$('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=async e=>{e.preventDefault();for(const f of e.dataTransfer.files)try{await ingest(f);}catch(err){$('status').textContent='가져오기 실패: '+err.message;}};$('reload').onclick=()=>{loaded=false;lookupData=null;$('status').textContent='다음 검색에서 최신 이력을 조회합니다.';};document.querySelector('.upload-button').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('file').click();}};const operationPairs = 'S01:D/B N11:AIN 2:W/I 14:LMN 3:B/G 8:L/G 10:D/S 20:2ND 438:SAU 80:SPP 25:CCM 441:C/A 451:DFX 67:PB2 94:PSU 95:U/F 96:UFC 60:3RD 66:A/M 87:PS3 100:M/D 105:PMC 202:LM2 140:SDA 141:SDC 203:LMK 495:PCI 503:LSC 500:SBM 510:SGN 512:ICO 290:EVI S31:S31'.split(' ').map(v=>v.split(':'));
const names=Object.fromEntries(operationPairs), codes=Object.fromEntries(operationPairs.map(([a,b])=>[b,a]));
const code=v=>String(v).replace(/^0+(?=\d)/,'');
const processLabel=v=>[v,names[code(v)]].filter(Boolean).join(' · ');
function matchesProcess(process, value){
 const [selectedCode, name]=value.split(' · ');
 if(name&&C.norm(names[code(selectedCode)])===C.norm(name))return code(process)===code(selectedCode);
 return C.norm(processLabel(process)).includes(C.norm(value));
}
const mergedWindows=()=>mergeSandiskRows([...windows.values()],Object.fromEntries(operationPairs.map(([id,label])=>[label.replaceAll('/',''),id])));
const identity=(c,l,p)=>JSON.stringify([C.customer(c),String(l).toUpperCase().trim().replace(/\s+/g,' '),code(p)]);
let db,windows=new Map(),visible=[],savedRows=[],selection=new Set();
let downloadingSearch=false;
const headers=['Customer','Process','Machine','Lot','Device','Bump Yield %','Assy Yield %','FT Yield %','In','Out','Window (h)'];
const values=r=>[r.customer,processLabel(r.process),r.machines.join(', '),r.lot,r.device,...['Bump','Assy','FT'].map(k=>r.yields[k]),r.start,r.end,r.hours];
function requestResult(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function writeRecords(store,rows){
 const tx=db.transaction(store,'readwrite');const done=new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});for(const row of rows)tx.objectStore(store).put(row);await done;
}
let cycleReady,lookupData,lookupEquipment=[];
function ensureCycle(onProgress=()=>{}){if(cycleReady)return cycleReady.then(()=>onProgress(1));return cycleReady=initCycle(onProgress).catch(error=>{cycleReady=null;throw error;});}
async function lookup(prefix){
 try{
  const records=[...mergedWindows(),...C.latest(lookupEquipment.length?lookupEquipment:equipment)]
   .map(row=>({...row,customer:sandiskCustomer(C.customer(row.customer))}));
  const term=id=>id==='customer'?sandiskCustomer(C.customer($(prefix+id).value)):$(prefix+id).value.trim();
  const selectedCustomer=term('customer');
  const customers=records.filter(r=>!selectedCustomer||r.customer===selectedCustomer);
  const processes=customers.filter(r=>r.process&&matchesProcess(r.process,term('process')));
  presentList(prefix+'customer',sheetCustomers.filter(customer=>customer.includes(selectedCustomer)));
  presentList(prefix+'process',processes.map(r=>processLabel(r.process)));
  presentList(prefix+'machine',processes.flatMap(r=>r.machines||[]).filter(m=>C.norm(m).includes(C.norm(term('machine')))));
 }catch(err){$('status').textContent=err.message;}
}
async function refreshSan(onProgress=()=>{}){
 const rows=await loadSan(true,onProgress);
 for(const row of rows){
  const process=row.process.replaceAll('/','')+'2';
  const id=JSON.stringify(['SAN2',row.lot,process,row.start]);
  windows.set(id,{...row,id,process,machines:[],end:'',hours:row.ct*24});
 }
}
async function initCycle(onProgress=()=>{}){
 const open=indexedDB.open('QACommonalityCycle',1);open.onupgradeneeded=()=>{for(const name of ['windows','searches'])open.result.createObjectStore(name,{keyPath:'id'});};
 db=await requestResult(open);
 for(const r of await requestResult(db.transaction('windows').objectStore('windows').getAll()))windows.set(r.id,r);
 refreshTrendTabs(windows.values());
 try{
  const {publish}=await import('../../shared/report-history.js');
  const legacy=new Map();
  for(const r of windows.values())if(r.rev)add(legacy,r.rev,r);
  for(const r of await Store.readCycleWindows(p=>onProgress(p*.8)))windows.set(r.id,r);
  if(legacy.size)setTimeout(()=>{(async()=>{for(const [rev,group] of legacy)await publish('qaCycleReports',rev,group,true);})().catch(console.warn);},0);
 }catch(error){$('status').textContent='Window time Firestore 동기화 실패 · '+error.message;}
 try{await refreshSan(p=>onProgress(.8+p*.2))}catch(e){$('status').textContent='SAN2 조회 실패 · '+e.message}
 savedRows=await requestResult(db.transaction('searches').objectStore('searches').getAll());listSaved();
}
async function importCycle(file){
 const [head,...lines]=C.csv((await file.text()).replace(/^\uFEFF/,''));if(!head.includes('LOT_ID')||!head.includes('CUST_ID')||!head.some(k=>k.endsWith('_IN_TIME')))throw Error('Cycle time CSV 열을 확인하세요.');
 const incoming=new Map(),rev=file.name.match(/START_(\d+)/i)?.[1]||'';
 for(const line of lines){
  const data=Object.fromEntries(head.map((key,i)=>[key,line[i]?.trim()||'']));
  for(const key of head.filter(k=>k.endsWith('_IN_TIME'))){
   const op=key.slice(0,-8),process=codes[op]||op,start=data[key],end=data[op+'_OUT_TIME'];if(!start&&!end)continue;
   const ms=v=>Date.parse(String(v||'').replaceAll('/','-').replace(' ','T')+'+09:00');
   const hours=(ms(end)-ms(start))/3600000,id=identity(data.CUST_ID,data.LOT_ID,process);
   incoming.set(id,{id,rev,customer:C.customer(data.CUST_ID),lot:data.LOT_ID,device:data.CUST_DEVICE,process,start,end,hours:Number.isFinite(hours)&&hours>=0?hours:null});
  }
 }
 const {publish}=await import('../../shared/report-history.js');
 if(!rev)throw Error('Cycle time 보고서 날짜를 확인하세요.');
 await publish('qaCycleReports',rev,[...incoming.values()]);
 const current=[...incoming.values()].filter(r=>(windows.get(r.id)?.rev||'')<=rev);
 await writeRecords('windows',current);for(const r of current)windows.set(r.id,r);
}
function listSaved(){
 const items=[...savedRows].reverse(),host=$('savedList');
 host.innerHTML=table(['조회 이름','저장 시각','Lot 행','작업'],items.map(s=>[s.name,new Date(s.id).toLocaleString(),s.rows.length,'']));
 host.querySelectorAll('tbody tr').forEach((row,i)=>{
  const item=items[i],cell=row.lastElementChild;
  for(const label of ['조회','삭제']){
   const button=document.createElement('button');button.textContent=label;cell.append(button);
   button.onclick=async()=>{if(label==='조회'){$('snapshot').innerHTML='<h3>'+esc(item.name)+'</h3>'+table(item.headers||headers,item.rows);return;}
    if(!confirm(item.name+' 조회 결과를 삭제할까요?'))return;
    const tx=db.transaction('searches','readwrite');tx.objectStore('searches').delete(item.id);
    tx.oncomplete=()=>{savedRows=savedRows.filter(s=>s.id!==item.id);$('snapshot').replaceChildren();listSaved();};
   };
  }
 });
}
function presentList(id,items){const list=$(id+'List');list.replaceChildren(...[...new Set(items)].sort().map(v=>new Option(v,v)));}
function printP(p){return Number.isFinite(p)?(p<0.0001?'<0.0001':p.toFixed(4)):'—';}
const anchors=new WeakMap();
function togglePick(set,key,order,event){
 const anchor=anchors.get(set);
 const start=set.has(anchor)?order.indexOf(anchor):-1,end=order.indexOf(key);
 if(event.shiftKey && start>=0 && end>=0){
  if(!event.ctrlKey && !event.metaKey)for(const item of order)set.delete(item);
  for(const item of order.slice(Math.min(start,end),Math.max(start,end)+1))set.add(item);
  return;
 }
 if(set.has(key)){set.delete(key);anchors.delete(set);return;}
 if(!event.ctrlKey && !event.metaKey)set.clear();
 set.add(key);anchors.set(set,key);
}
function familyKey(row){
 return JSON.stringify([row.customer, row.process, C.baseLot(row.lot)]);
}

// Only combine records when both endpoints agree within the CSV's one-second resolution.
function operationFamilies(rows){
 const families=new Map();
 for(const row of rows)add(families,familyKey(row),{row,start:eventTime(row.start),end:eventTime(row.end)});
 const groups=[];
 for(const entries of families.values()){
  entries.sort((a,b)=>a.start-b.start || a.end-b.end || a.row.lot.localeCompare(b.row.lot));
  const runs=[];
  for(const {row,start,end} of entries){
   let match;
   if(Number.isFinite(start)&&Number.isFinite(end)){
    for(let i=runs.length-1;i>=0;i--){
     const run=runs[i];
     if(start-run.firstStart>1000)break;
     if(Math.max(run.lastEnd,end)-Math.min(run.firstEnd,end)<=1000){match=run;break;}
    }
   }
   if(!match){
    match={firstStart:start,firstEnd:end,lastEnd:end,rows:[]};
    runs.push(match);
   }
   match.rows.push(row);
   match.firstEnd=Math.min(match.firstEnd,end);
   match.lastEnd=Math.max(match.lastEnd,end);
  }
  for(const run of runs){
   const parent=run.rows.find(r=>C.norm(r.lot)===C.baseLot(r.lot));
   run.hours=parent?.hours??C.describe(run.rows.map(r=>r.hours)).mean;
  }
  groups.push(runs);
 }
 return groups;
}
function runSummary(rows){
 return C.describe(operationFamilies(rows).flat().map(run=>run.hours));
}

// Merge centered sums of squares without subtracting two nearly equal variances.
function mergeStats(left,right){
 if(!left.n)return right;
 if(!right.n)return left;
 const n=left.n+right.n,delta=right.mean-left.mean;
 return {n,mean:left.mean+delta*(right.n/n),ss:left.ss+right.ss+delta**2*(left.n/n)*right.n};
}
function rankLots(rows,direction,targets=rows){
 const families=operationFamilies(rows),empty={n:0,mean:0,ss:0};
 const summaries=families.map(runs=>runs.reduce((stats,run)=>mergeStats(stats,{n:1,mean:run.hours,ss:0}),empty));
 const prefix=[empty];
 for(const stats of summaries)prefix.push(mergeStats(prefix.at(-1),stats));
 const tests=prefix.at(-1).n,results=[],withoutFamily=new Map();
 let suffix=empty;
 for(let i=families.length-1;i>=0;i--){
  const peers=mergeStats(prefix[i],suffix);
  suffix=mergeStats(summaries[i],suffix);
  withoutFamily.set(familyKey(families[i][0].rows[0]),peers);
 }
 for(const runs of targets===rows?families:operationFamilies(targets)){
  const peers=withoutFamily.get(familyKey(runs[0].rows[0]))||prefix.at(-1);
  for(const run of runs){
   let p=null;
   if(peers.n>=2&&peers.ss>0){
    const df=peers.n-1;
    const t=(run.hours-peers.mean)/Math.sqrt(peers.ss/df*(1+1/peers.n));
    const tail=C.beta(df/(df+t*t),df/2,.5)/2;
    const raw=direction==='both'?2*tail:(direction==='low'?t<=0:t>=0)?tail:1-tail;
    p=Math.min(1,tests*raw);
   }
   for(const row of run.rows)results.push({row,peerMean:peers.n?peers.mean:null,p});
  }
 }
 return results.sort((a,b)=>b.row.hours-a.row.hours);
}
let loaded=false,loadedScope=null,loadedEquipmentScope=null,serial=0,population=[],neighborCount=5,neighborsEnabled=false,contextGroups=new Map();
const stages=['Bump','Assy','FT'];
const outputHeaders=[...headers,'전체 고객 p','동일 고객 p','판정'];
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const start=new Date(today+'T00:00:00Z');
start.setUTCDate(start.getUTCDate()-14);
$('from').value=start.toISOString().slice(0,10);
$('to').value=today;

function add(map,key,value){
 if(!map.has(key))map.set(key,[]);
 map.get(key).push(value);
}
function reportIndex(){
 const index=new Map();
 for(const report of yieldRecords){
  if(!stages.includes(report.metric))continue;
  const aliases=[report.lot,...report.aliases||[]];
  if(report.customer==='MTK'&&report.metric==='FT')aliases.push(...aliases.map(mtkLotFamily));
  for(const alias of new Set(aliases.map(C.norm).filter(Boolean))){
   add(index,JSON.stringify([report.customer,alias]),report);
  }
 }
 return index;
}
function stageYield(reports){
 if(!reports.length)return null;
 if(reports.length===1)return reports[0].yield;
 if(reports.some(r=>!(r.input>0)))return null;
 return reports.reduce((n,r)=>n+r.input*r.yield,0)/reports.reduce((n,r)=>n+r.input,0);
}
function matchesLotQuery(row,query){
 return C.norm(row.lot+' '+(row.device||'')).includes(query)||
  (row.customer==='MTK'&&mtkLotsMatch(row.lot,query));
}
function lotQueries(value){
 return [...new Set(value.split(/[,;\r\n]+/).map(C.norm).filter(Boolean))];
}
function windowCohorts(source,equipmentRows,{from,to,process,machine},timeline=null){
 const groups=new Map();
 const equipmentById=new Map(C.latest(equipmentRows).map(row=>[identity(row.customer,row.lot,row.process),row]));
 for(const w of source){
  if(!Number.isFinite(w.hours))continue;
  const outDay=C.day(w.end),inPeriod=outDay&&outDay>=from&&outDay<=to;
  if(!inPeriod&&(!timeline||!C.day(w.start)))continue;
  if(!matchesProcess(w.process,process))continue;
  const exact=equipmentById.get(identity(w.customer,w.lot,w.process));
  const machines=exact?.machines||[];
  const exposures=machine?machines.filter(m=>C.norm(m).includes(machine)):[''];
  for(const unit of exposures){
   const parent=!timeline&&!exact?equipmentById.get(identity(w.customer,C.baseLot(w.lot),w.process)):null;
   const row={...w,usedMachines:parent?.machines||machines,machines:unit?[unit]:machines,machineParent:parent?.lot||'',machineUnit:unit,sourceId:w.id,id:JSON.stringify([w.id,unit])};
   const key=JSON.stringify([code(w.process),unit]);
   if(timeline)add(timeline,key,row);
   if(inPeriod)add(groups,key,row);
  }
 }
 return groups;
}
function comparisonSettings(){
 return {from:$('from').value,to:$('to').value,direction:$('direction').value,process:$('process').value.trim(),machine:C.norm($('machine').value)};
}
function applyComparisons(group,direction){
 const customers=new Map();
 for(const entry of rankLots(group,direction)){
  entry.row.all=entry;
  add(customers,entry.row.customer,entry.row);
 }
 for(const rows of customers.values()){
  for(const entry of rankLots(rows,direction))entry.row.own=entry;
 }
}
function buildResults(){
 const index=reportIndex(),settings=comparisonSettings();
 const customer=sandiskCustomer(C.customer($('customer').value)),queries=lotQueries($('query').value);
 contextGroups=new Map();
 const groups=windowCohorts(mergedWindows(),equipment,settings,contextGroups);
 for(const rows of contextGroups.values())for(const w of rows){
  const exact=index.get(JSON.stringify([w.customer,C.norm(w.lot)]))||[];
  // A split Lot may have only a parent-level yield. Keep its scope visible.
  const parent=index.get(JSON.stringify([w.customer,C.baseLot(w.lot)]))||[];
  const familyFt=w.customer==='MTK'
   ?(index.get(JSON.stringify([w.customer,C.norm(mtkLotFamily(w.lot))]))||[]).filter(r=>r.metric==='FT')
   :[];
  const records=[...exact,...parent.filter(y=>!exact.some(r=>r.metric===y.metric)).map(y=>({...y,parent:true}))];
  for(const report of familyFt){
   if(!records.some(r=>r.id===report.id))records.push({...report,parent:true});
  }
  w.reports=records;
  w.yields=Object.fromEntries(stages.map(stage=>[stage,stageYield(records.filter(r=>r.metric===stage))]));
 }
 population=[];visible=[];
 for(const group of groups.values()){
  applyComparisons(group,settings.direction);
  for(const r of group){
   r.cohort=group;
   r.flag=[r.all,r.own].some(x=>Number.isFinite(x.p)&&x.p<.05);
   if(customer&&!C.norm(r.customer).includes(customer))continue;
   population.push(r);
   if(!queries.length||queries.some(query=>matchesLotQuery(r,query)))visible.push(r);
  }
 }
 visible.sort((a,b)=>Number(b.flag)-Number(a.flag)||(Math.min(a.all.p??1,a.own.p??1)-Math.min(b.all.p??1,b.own.p??1))||b.hours-a.hours);
}
function verdict(r){
 const labels=[];
 for(const [name,result] of [['전체',r.all],['고객',r.own]]){
  if(result.p!=null&&result.p<.05)labels.push(name+' '+(r.hours>result.peerMean?'오래 걸림':'미리 나옴'));
 }
 return labels.join(' · ')||(r.all.p==null&&r.own.p==null?'계산 불가':'미검출');
}
function cells(r){return [...values(r),printP(r.all.p),printP(r.own.p),verdict(r)];}
function bulkSelection(event,selected,order){
 if(event.type!=='keydown')return false;
 const all=(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='a';
 if(!all&&event.key!=='Escape')return false;
 event.preventDefault();
 event.stopPropagation();
 selected.clear();
 anchors.delete(selected);
 if(all)for(const key of order)selected.add(key);
 return true;
}
function draw(){
 const host=$('equipment'),order=visible.map(row=>row.id);
 $('downloadSearch').disabled=downloadingSearch||!visible.length;
 host.innerHTML=table(outputHeaders,visible.map(cells));
 const rows=host.querySelectorAll('tbody tr');
 const summary=visible.length+'행 · 유의 후보 '+visible.filter(row=>row.flag).length+'행';
 function paint(){
  rows.forEach((row,i)=>{
   const picked=selection.has(order[i]);
   row.classList.toggle('picked',picked);
   row.setAttribute('aria-selected',picked);
  });
  $('count').textContent=summary+' · 선택 '+selection.size+'행';
 }
 rows.forEach((row,i)=>{
  row.tabIndex=0;
  row.dataset.index=i;
  row.classList.toggle('flag',visible[i].flag);
 });
 function handle(event){
  const row=event.target.closest('tr[data-index]');
  if(!row)return;
  if(!bulkSelection(event,selection,order)){
   if(event.type==='keydown'&&!['Enter',' '].includes(event.key))return;
   event.preventDefault();
   row.focus({preventScroll:true});
   togglePick(selection,order[Number(row.dataset.index)],order,event);
  }
  paint();
  details();
 }
 host.onclick=host.onkeydown=handle;
 paint();
}
function paretoChart(pairs,total,scale,unit){
 if(!pairs.length)return '불량 모드별 수량 없음';
 const width=Math.max(360,pairs.length*90+96), left=62,right=width-48,top=25,bottom=172;
 const step=(right-left)/pairs.length, max=pairs[0][1]*scale*1.08;
 const grid=[0,.25,.5,.75,1].map(f=>{
  const y=bottom-f*(bottom-top);
  return '<path d="M'+left+' '+y+'H'+right+'" stroke="#dbe5ee"/><text x="'+(left-6)+'" y="'+(y+4)+'" text-anchor="end">'+esc(fmt(Number((max*f).toPrecision(3))))+'</text><text x="'+(right+6)+'" y="'+(y+4)+'">'+f*100+'%</text>';
 }).join('');
 let running=0;
 const points=[],bars=pairs.map(([label,qty],i)=>{
  const x=left+step*(i+.5),height=qty*scale/max*(bottom-top),pct=100*(running+=qty)/total, y=bottom-pct/100*(bottom-top);
  points.push([x,y,pct]);
  const detail=label+' · '+fmt(qty*scale)+' '+unit+' · 누적 '+pct.toFixed(1)+'%';
  return '<g><title>'+esc(detail)+'</title><rect x="'+(x-13)+'" y="'+(bottom-height)+'" width="26" height="'+height+'" fill="#1697d5"/>'+(unit==='DPPM'?'<text x="'+x+'" y="'+(bottom-height+14)+'" text-anchor="middle" font-size="10" fill="#163b5b">'+esc(fmt(Number((qty*scale).toPrecision(4))))+' ppm</text>':'')+'<text transform="translate('+x+' '+(bottom+14)+') rotate(-30)" text-anchor="end">'+esc(label)+'</text></g>';
 }).join('');
 const labels=points.map(([x,y,p])=>'<circle cx="'+x+'" cy="'+y+'" r="3" fill="#0b9fae"/><text class="pareto-value" x="'+x+'" y="'+(y-6)+'" text-anchor="middle">'+p.toFixed(1)+'%</text>').join('');
 return '<div class="pareto-scroll"><svg role="img" aria-label="Defect Pareto" width="'+width+'" height="245" viewBox="0 0 '+width+' 245">'+grid+bars+'<polyline points="'+points.map(([x,y])=>x+','+y).join(' ')+'" fill="none" stroke="#0b9fae" stroke-width="2"/>'+labels+'</svg></div>';
}
const holdIndex=new Map();
let holdAvailable=false;
const assyOperations=new Set('N11 2 14 3 8 10 20 438 80 25 441 451 67 94 95 96 60 66 87 100 105 202 140 141 203 495 503 500 510 512 290 S31 MUF'.split(' '));
function holdLotKey(customer,lot){
 const c=sandiskCustomer(C.customer(customer));
 return JSON.stringify([c,c==='MTK'?mtkLotFamily(lot):C.baseLot(lot)]);
}
async function loadHoldHistory(){
 try{
  const events=await history('qaMesHoldEvents');
  holdIndex.clear();
  for(const event of episodes(events.filter(r=>r.customer&&r.lot&&r.start))){
   add(holdIndex,holdLotKey(event.customer,event.lot),event);
  }
  holdAvailable=true;
  return '';
 }catch(e){holdAvailable=false;return 'Hold 이력 조회 실패 · '+e.message;}
}
function holdStage(operation){
 const op=C.norm(operation),process=code(op);
 if(/^(BUMP|BP[0-9])/.test(op))return 'Bump';
 if(/^(FT|TEST|SLT|TF[0-9]|ET[0-9])/.test(op))return 'FT';
 if(assyOperations.has(process))return 'Assy';
 return '';
}
function holdBadges(rows,stage){
 if(!holdAvailable)return '<span class="hold-badge">Hold 이력 조회 불가</span>';
 const events=[...new Set(rows.flatMap(r=>holdIndex.get(holdLotKey(r.customer,r.lot))||[]))];
 const matches=events.filter(r=>holdStage(r.operation)===stage||(!holdStage(r.operation)&&stage==='Assy'))
  .sort((a,b)=>b.start.localeCompare(a.start));
 if(!matches.length)return '<span class="hold-badge">'+(events.length?'이 공정 Hold 이력 없음':'No Hold')+'</span>';
 const md=stamp=>dateOf(stamp).slice(5).replace('-','/');
 return matches.map(event=>{
  const released=event.end&&dateOf(event.end)<=today;
  const text=md(event.start)+' Hold'+(released?' → '+md(event.end)+' Released':'');
  const operation=(event.operation?processLabel(event.operation):'공정 미기재')+(!holdStage(event.operation)&&event.operation?' · 공정 분류 미확인':'');
  return '<span class="hold-badge '+(released?'released':'holding')+'" title="'+esc(event.reason||'')+'">'+esc(event.lot+' · '+operation+' · '+text)+'</span>';
 }).join('');
}
function stageCards(rows){
 const reports=[...new Map(rows.flatMap(r=>r.reports).map(y=>[y.id,y])).values()];
 return '<div class="stages">'+stages.map(stage=>{
  const data=reports.filter(r=>r.metric===stage),qty=new Map();
  for(const r of data)for(const [mode,n] of Object.entries(r.defects||{}))if(n>0)qty.set(mode,(qty.get(mode)||0)+n);
  const pairs=[...qty].sort((a,b)=>b[1]-a[1]),total=pairs.reduce((n,p)=>n+p[1],0);
  const hasInput=data.every(r=>r.input>0);
  const input=data.reduce((sum,r)=>sum+(r.input||0),0);
  const scale=hasInput&&input>0?1e6/input:1;
  const unit=scale===1&&!(hasInput&&input>0)?'Qty':'DPPM';
  const chart=!pairs.length&&data.length&&data.every(r=>r.input>0&&r.reject===0)?'<p>'+stage+' 불량 0건</p>':paretoChart(pairs,total,scale,unit);
  const y=stageYield(data);
  const note=[...new Set(data.map(r=>r.defectNote).filter(Boolean))].join(' · ');
  return '<section class="stage"><h3>'+stage+' Yield</h3><strong>'+(y==null?'—':fmt(y)+'%')+'</strong>'+ (data.some(y=>y.parent)?' · 모 Lot 수율 포함':'')+'<div class="stage-hold">'+holdBadges(rows,stage)+'</div><h4>Defect Pareto · '+unit+' / 누적 %</h4>'+chart+(note?'<small>'+esc(note)+'</small>':'')+'</section>';
 }).join('')+'</div>';
}
let detailObserver=null;
const timelineFilters=new Map();

function neighborRows(source,members,count,customers,machines){
 const eligible=source.filter(row=>(!customers.size||customers.has(row.customer))&&
  (!machines.size||(row.machines.length?row.machines:['']).some(machine=>machines.has(machine))));
 if(!members.some(row=>Number.isFinite(eventTime(row.start)))){
  const ids=new Set(members.map(row=>row.id));
  return eligible.filter(row=>ids.has(row.id));
 }
 return lotNeighbors(eligible,members,count,row=>eventTime(row.start));
}

function timelineRows(matches,anchors){
 const rows=new Map(matches.map(row=>[row.id,row]));
 for(const anchor of anchors)if(!rows.has(anchor.id))rows.set(anchor.id,anchor);
 return [...rows.values()].sort((a,b)=>{
  const aTime=eventTime(a.start),bTime=eventTime(b.start);
  return (Number.isFinite(aTime)?aTime:Infinity)-(Number.isFinite(bTime)?bTime:Infinity)||a.lot.localeCompare(b.lot);
 });
}
function checkboxChoices({list,updateMatches},choices,selected,label,onChange,anchorValues){
 const options=[...new Set([...choices,...selected,...anchorValues])].sort((a,b)=>label(a).localeCompare(label(b)));
 list.replaceChildren();
 for(const value of options){
  const item=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.value=value;input.checked=selected.has(value);
  input.onchange=()=>{
   if(input.checked)selected.add(value);else selected.delete(value);
   onChange();
   [...list.querySelectorAll('input')].find(option=>option.value===value)?.focus({preventScroll:true});
  };
  const name=document.createElement('span');
  name.textContent=label(value);
  if(anchorValues.has(value)){
   name.className='anchor-label';
   name.title='검색 결과에서 선택한 Lot';
  }
  item.append(input,name);
  list.append(item);
 }
 updateMatches();
}
function timelineFilter(label){
 const button=document.createElement('button');
 button.type='button';
 button.className='timeline-filter-button';
 button.textContent=label;
 const options=document.createElement('div');
 options.className='timeline-options';
 options.popover='auto';
 options.setAttribute('aria-label',label+' 필터');
 button.popoverTargetElement=options;
 const search=document.createElement('input'),list=document.createElement('div'),empty=document.createElement('p');
 search.type='search';
 search.className='timeline-filter-search';
 search.placeholder=label+' 검색';
 search.setAttribute('aria-label',search.placeholder);
 search.autofocus=true;
 empty.className='timeline-filter-empty';
 empty.setAttribute('role','status');
 options.append(search,list,empty);
 function updateMatches(){
  const query=C.norm(search.value);
  let shown=0;
  for(const choice of list.children){
   choice.hidden=!C.norm(choice.textContent).includes(query);
   if(!choice.hidden)shown++;
  }
  empty.hidden=shown>0;
  empty.textContent=query?'검색 결과 없음':'표에 표시된 항목 없음';
 }
 search.addEventListener('input',updateMatches);
 search.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  event.preventDefault();
  options.hidePopover();
  button.focus({preventScroll:true});
 });
 options.addEventListener('beforetoggle',event=>{
  if(event.newState!=='open')return;
  const rect=button.getBoundingClientRect(),width=Math.min(200,window.innerWidth-16);
  options.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-width-8))+'px';
  const below=window.innerHeight-rect.bottom-12,above=rect.top-12;
  const opensUp=below<160&&above>below;
  options.style.top=opensUp?'auto':rect.bottom+4+'px';
  options.style.bottom=opensUp?window.innerHeight-rect.top+4+'px':'auto';
  options.style.maxHeight=Math.min(240,Math.max(48,opensUp?above:below))+'px';
 });
 return {button,options,list,updateMatches};
}
function closeTimelineFilters(event){
 for(const menu of $('comparison').querySelectorAll('.timeline-options:popover-open')){
  if(!menu.contains(event.target instanceof Node?event.target:null))menu.hidePopover();
 }
}
document.addEventListener('scroll',closeTimelineFilters,true);
window.addEventListener('resize',closeTimelineFilters);
document.addEventListener('keydown',event=>{
 if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.altKey||event.metaKey||event.key.toLowerCase()!=='f')return;
 if($('searchSheet').hidden||event.target.closest?.('input:not([type=checkbox]),textarea,select,[contenteditable]:not([contenteditable=false])'))return;
 if(![...timelineFilters.values()].some(({customers,machines})=>customers.size||machines.size))return;
 event.preventDefault();
 timelineFilters.clear();
 details();
});

function details(){
 const host=$('comparison'),selected=visible.filter(r=>selection.has(r.id));
 detailObserver?.disconnect();
 host.replaceChildren();if(!selected.length)return;
 host.innerHTML='<h3>Timeline 별 전후 Lot 포함</h3>';
 const timelineControls=document.createElement('div');timelineControls.className='timeline-controls';
 const toggle=document.createElement('label');toggle.className='neighbor-switch';
 const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=neighborsEnabled;checkbox.setAttribute('aria-label','전후 Lot 포함');
 const track=document.createElement('span');track.className='neighbor-track';track.innerHTML='<span class="neighbor-state">'+(neighborsEnabled?'On':'Off')+'</span><span class="neighbor-thumb">전후 Lot</span>';
 checkbox.onchange=async()=>{
  neighborsEnabled=checkbox.checked;
  track.querySelector('.neighbor-state').textContent=neighborsEnabled?'On':'Off';input.disabled=!neighborsEnabled;
  if(neighborsEnabled&&loadedScope){
   busy=true;checkbox.disabled=true;setLoading(0);
   try{const [result,e]=await Promise.all([loadYields('',p=>setLoading(Math.floor(p*80))),Store.load().then(e=>{setLoading(85);return e;})]);yieldRecords=result.records;equipment=e.records;loadedScope='';loadedEquipmentScope='';if(result.errors.length||e.error)$('status').textContent=[...result.errors,e.error].filter(Boolean).join(' / ');buildResults();}
   catch(error){$('status').textContent=error.message;}
   finally{busy=false;checkbox.disabled=false;const loading=$('commonalityLoading');if(loading)loading.hidden=true;}
  }
  details();
 };toggle.append(checkbox,track);
 const control=document.createElement('label');control.textContent='전후 # Lot ';
 const input=document.createElement('input');input.type='number';input.min='5';input.step='5';input.value=neighborCount;input.disabled=!neighborsEnabled;input.style.width='90px';
 input.onchange=()=>{neighborCount=Math.max(5,Math.round((Number(input.value)||5)/5)*5);details();};
 control.append(input);timelineControls.append(toggle,control);
 if(neighborsEnabled){
  const shortcut=document.createElement('small');
  shortcut.className='timeline-shortcut';
  shortcut.textContent='F로 필터 초기화';
  timelineControls.append(shortcut);
 }
 host.append(timelineControls);
 const pending=new Map();
 const fragment=document.createDocumentFragment();
 function addDetail(render){
  const block=document.createElement('div');
  fragment.append(block);
  if(selected.length<=20||!('IntersectionObserver' in window)){render(block);return;}
  block.className='pending-detail';
  pending.set(block,render);
 }
 const groups=new Map();
 for(const row of selected)add(groups,row.cohort,row);
 for(const [cohort,members] of [...groups].sort((a,b)=>Store.compareProcesses(a[1][0].process,b[1][0].process))){
  addDetail(block=>{
   const first=members[0],key=JSON.stringify([code(first.process),$('machine').value?first.machines[0]:'']);
   const source=contextGroups.get(key)||cohort;
   if(!timelineFilters.has(key))timelineFilters.set(key,{customers:new Set(),machines:new Set()});
   const {customers,machines}=timelineFilters.get(key);
   const anchorCustomers=new Set(members.map(row=>row.customer));
   const anchorMachines=new Set(members.flatMap(row=>row.machines.length?row.machines:['']));
   const empty=new Set(),direction=$('direction').value;
   const customerFilter=timelineFilter('Customer'),machineFilter=timelineFilter('장비 #');
   machineFilter.options.classList.add('machine-options');
   const render=()=>{
    const openFilter=[customerFilter,machineFilter].find(filter=>filter.options.matches(':popover-open'));
    openFilter?.options.hidePopover();
    const neighbors=(cust,tools)=>neighborRows(source,members,neighborCount,cust,tools);
    const matches=neighborsEnabled?neighbors(customers,machines):null;
    const expanded=(matches?timelineRows(matches,members):members).map(row=>({...row}));
    const matchingIds=new Set((matches||[]).map(row=>row.id));
    const peers=expanded.filter(row=>matchingIds.has(row.id));
    const byCustomer=new Map(),targets=new Map();
    for(const row of cohort)add(byCustomer,row.customer,row);
    for(const row of expanded)add(targets,row.customer,row);
    for(const entry of rankLots(cohort,direction,expanded))entry.row.all=entry;
    for(const [customer,rows] of targets){
     for(const entry of rankLots(byCustomer.get(customer)||[],direction,rows))entry.row.own=entry;
    }
    if(neighborsEnabled){
     for(const entry of rankLots(peers,direction,expanded))entry.row.local=entry;
     const customerChoices=customers.size?[...matches,...neighbors(empty,machines)]:matches;
     const machineChoices=machines.size?[...matches,...neighbors(customers,empty)]:matches;
     checkboxChoices(customerFilter,customerChoices.map(row=>row.customer),customers,v=>v,render,anchorCustomers);
     checkboxChoices(machineFilter,machineChoices.flatMap(row=>row.machines.length?row.machines:['']),machines,v=>v||'미기록',render,anchorMachines);
     customerFilter.button.textContent='Customer'+(customers.size?' ('+customers.size+')':'');
     machineFilter.button.textContent='장비 #'+(machines.size?' ('+machines.size+')':'');
    }
    block.innerHTML=selectionPanel(cohort,expanded,members,matches?peers:null);
    if(neighborsEnabled){
     const headers=block.querySelectorAll('thead th');
     headers[0].replaceChildren(customerFilter.button,customerFilter.options);
     headers[2].replaceChildren(machineFilter.button,machineFilter.options);
     openFilter?.button.click();
    }
    const anchors=new Set(members.map(row=>row.id));
    block.querySelectorAll('tbody tr').forEach((row,index)=>{
     if(!expanded[index]||!anchors.has(expanded[index].id))return;
     const marker=document.createElement('span');marker.textContent='■';marker.title='검색 결과에서 선택한 Lot';marker.setAttribute('aria-label','원래 선택한 Lot');
     marker.style.cssText='display:inline-block;width:14px;height:14px;background:#ff0;border:1px solid #222;color:transparent;margin-left:8px;vertical-align:middle';
     row.lastElementChild.append(marker);
    });
    linkLotDetails(block.firstElementChild,expanded);
   };
   render();
  });
 }
 for(const r of new Map(selected.map(r=>[JSON.stringify([r.customer,r.lot]),r])).values()){
  addDetail(block=>{block.innerHTML='<h4>'+esc(r.customer+' · '+r.lot)+'</h4>'+stageCards([r])+specDetails(r);});
 }
 host.append(fragment);
 if(pending.size){
  detailObserver=new IntersectionObserver((entries,observer)=>{
   for(const {target,isIntersecting} of entries){
    if(!isIntersecting||!target.isConnected||!pending.has(target))continue;
    observer.unobserve(target);
    pending.get(target)(target);
    target.classList.remove('pending-detail');
    pending.delete(target);
   }
  },{rootMargin:'250px 0px'});
  for(const block of pending.keys())detailObserver.observe(block);
 }
 if(selected.length>1){
  const button=document.createElement('button');button.textContent='선택 그룹과 다른 Lot 비교';
  const body=document.createElement('div');host.append(button,body);
  button.onclick=()=>{
   const cohorts=new Map();
   for(const r of selected)add(cohorts,JSON.stringify([r.process,$('machine').value?r.machines[0]:'']),r);
   body.replaceChildren();
   for(const [key,group] of [...cohorts].sort((a,b)=>Store.compareProcesses(a[1][0].process,b[1][0].process))){
    const [process,m]=JSON.parse(key),ids=new Set(group.map(familyKey));
    const others=population.filter(x=>x.process===process&&(!m||x.machines.includes(m))&&!ids.has(familyKey(x)));
    body.insertAdjacentHTML('beforeend','<h3>'+esc(processLabel(process)+' '+m)+'</h3>');
    for(const [name,list] of [['선택 그룹',group],['다른 Lot',others]]){
     body.insertAdjacentHTML('beforeend','<h4>'+name+' · '+list.length+' Lot · 평균 Window '+fmt(runSummary(list).mean)+' h</h4>'+stageCards(list));
    }
   }
  };
 }
}
async function search(){
 if(busy){$('status').textContent='데이터 처리 중입니다. 완료 후 검색하세요.';return;}
 if(!$('from').value||!$('to').value||$('from').value>$('to').value){$('count').textContent='조회 기간을 확인하세요.';return;}
 const token=++serial;busy=true;
 const scope=neighborsEnabled?'':['MTK','MNT','BDR','SAN'].includes(sandiskCustomer(C.customer($('customer').value)))?sandiskCustomer(C.customer($('customer').value)):'';
 const equipmentScope=scope&&!$('machine').value.trim()?scope:'';
 const equipmentReady=loaded&&loadedEquipmentScope===equipmentScope;
 const progress={windows:0,equipment:equipmentReady?1:0,yields:0,hold:loaded?1:0};
 const update=(part,value)=>{progress[part]=value;setLoading(Math.floor(95*(progress.windows*.45+progress.equipment*.15+progress.yields*.3+progress.hold*.1)));};
 setLoading(0);$('lotSearch').disabled=true;
 try{
  const force=!loaded;
  const [,e,y,holdError]=await Promise.all([
   ensureCycle(p=>update('windows',p)),
   equipmentReady?Promise.resolve({records:equipment,error:''}):(equipmentScope?Store.loadCustomer(equipmentScope,force):Store.load(force)).then(result=>{update('equipment',1);return result;}),
   loaded&&loadedScope===scope?Promise.resolve({records:yieldRecords,errors:[]}).then(result=>{update('yields',1);return result;}):loadYields(scope,p=>update('yields',p),force),
   loaded?Promise.resolve(''):loadHoldHistory().then(result=>{update('hold',1);return result;})
  ]);
  equipment=e.records;yieldRecords=y.records;loaded=true;loadedScope=scope;loadedEquipmentScope=equipmentScope;
  $('status').textContent=[e.error,...y.errors,holdError].filter(Boolean).join(' / ');
  if(token!==serial)return;
  setLoading(95);await new Promise(requestAnimationFrame);
  selection.clear();anchors.delete(selection);buildResults();draw();details();
  setLoading(100);
 }catch(e){$('status').textContent='조회 실패 · '+e.message;}finally{busy=false;$('lotSearch').disabled=false;const box=$('commonalityLoading');if(box)box.hidden=true;}
}
function setLoading(value){
 let box=$('commonalityLoading');
 if(!box){box=document.createElement('div');box.id='commonalityLoading';box.className='commonality-loading';box.setAttribute('role','status');box.innerHTML='<div><strong>Loading</strong><span class="loading-percent"></span></div><progress max="100" value="0" aria-label="조회 진행률"></progress>';$('searchSheet').prepend(box);}
 box.hidden=false;const percent=Math.max(Number(box.querySelector('progress').value)||0,value===0?0:value);
 box.querySelector('progress').value=value===0?0:percent;box.querySelector('.loading-percent').textContent=(value===0?0:percent)+'%';
}
function clear(){
 detailObserver?.disconnect();
 serial++;visible=[];population=[];selection.clear();anchors.delete(selection);timelineFilters.clear();
 $('downloadSearch').disabled=true;
 for(const id of ['count','equipment','comparison','snapshot'])$(id).replaceChildren();
}
$('lotSearch').onclick=search;
for(const id of ['customer','process','machine','query','from','to','direction']){
 $(id).addEventListener('input',clear);
 if(['customer','process','machine'].includes(id))for(const event of ['focus','input'])$(id).addEventListener(event,()=>lookup(''));
 $(id).addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;
  if(id==='query'){
   if(!e.ctrlKey&&!e.metaKey)return;
   e.preventDefault();search();return;
  }
  queueMicrotask(()=>{if(!e.defaultPrevented)search();});
 });
}
$('resetSearch').onclick=()=>{for(const id of ['customer','process','machine','query'])$(id).value='';$('direction').value='high';$('from').value=start.toISOString().slice(0,10);$('to').value=today;clear();};
$('saveSearch').onclick=async()=>{
 const rows=selection.size?visible.filter(r=>selection.has(r.id)):visible;if(!rows.length)return;
 const name=['customer','process','machine','query'].map(id=>$(id).value.trim()).filter(Boolean).join(' / ')||'전체 고객 · 전체 공정';
 const item={id:new Date().toISOString(),name,headers:outputHeaders,rows:rows.map(cells)};
 await writeRecords('searches',[item]);savedRows.push(item);listSaved();
};
function dedicatedModelLookup(sheets){
 const index=new Map();
 for(const sheet of sheets)for(const row of sheet.dedicated||[]){
  const customer=C.customer(row.customer||sheet.customer);
  const registeredDevice=String(row.device||'').split(/[,;/]+/).map(devicePrefix);
  const processes=String(row.fields?.['Oper Code']||'').match(/\b(?:[A-Z]?\d{1,4}[A-Z]?)\b/gi)||[];
  const equipment=[
   {tools:row.qualTools||toolsIn(row.fields?.['Qual Tool']),model:row.fields?.['Machine/Model']},
   ...(row.expansions||[])
  ];
  for(const {tools,model} of equipment){
   const label=String(model||'').trim();
   if(!label||/^[-—]+$/.test(label))continue;
   for(const tool of tools||[])for(const process of processes.length?processes:['']){
    const key=JSON.stringify([customer,C.norm(tool)]);
    if(!index.has(key))index.set(key,[]);
    index.get(key).push({process:operationCode(process),devices:registeredDevice,label});
   }
  }
 }
 return row=>{
  const customer=C.customer(row.customer),process=operationCode(row.process),device=devicePrefix(row.device);
  return [...new Set(row.machines.flatMap(tool=>{
   const entries=index.get(JSON.stringify([customer,C.norm(tool)]))||[];
   const sameProcess=entries.filter(entry=>entry.process===process);
   const candidates=sameProcess.length?sameProcess:entries.filter(entry=>!entry.process);
   const exact=candidates.filter(entry=>device&&entry.devices.includes(device));
   const labels=new Map((exact.length?exact:candidates).map(entry=>[C.norm(entry.label),entry.label]));
   return labels.size===1?[...labels.values()]:[];
  }))].join(' / ');
 };
}
$('downloadSearch').onclick=async()=>{
 if(!visible.length||downloadingSearch)return;
 const snapshot=visible.slice(),filename='Commonality_'+$('from').value+'_'+$('to').value+'.xlsx';
 const button=$('downloadSearch');
 downloadingSearch=true;button.disabled=true;button.textContent='Excel 준비 중…';
 try{
  const {loadNPI}=await import('../../shared/qa-cloud.js?v=20261204-npi-reset');
  const modelFor=dedicatedModelLookup(await loadNPI());
  const rows=snapshot.map(row=>{
   const fields=values(row);
   fields.splice(3,0,modelFor(row));
   return [...fields,row.all.p,row.own.p,verdict(row)].map(value=>typeof value==='number'&&!Number.isFinite(value)?null:value);
  });
  const exportHeaders=outputHeaders.slice();
  exportHeaders.splice(3,0,'Machine/Model');
  const sheet=XLSX.utils.aoa_to_sheet([exportHeaders,...rows]);
  sheet['!autofilter']={ref:sheet['!ref']};
  sheet['!cols']=[12,22,20,32,25,35,14,14,14,22,22,14,14,14,26].map(wch=>({wch}));
  for(let i=0;i<rows.length;i++)for(const col of [headers.length+1,headers.length+2]){
   const cell=sheet[XLSX.utils.encode_cell({r:i+1,c:col})];
   if(cell?.t==='n')cell.z='[<0.0001]"<0.0001";0.0000';
  }
  const workbook=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook,sheet,'Commonality');
  XLSX.writeFile(workbook,filename);
 }catch(error){$('status').textContent='Excel 다운로드 실패 · '+error.message;}
 finally{
  downloadingSearch=false;
  button.disabled=!visible.length;button.textContent='Excel 다운로드';
 }
};
$('savedList').parentElement.addEventListener('toggle',e=>{if(e.currentTarget.open)ensureCycle().catch(err=>{$('status').textContent=err.message;});});
QAAutoMail.startMany(['mclist','cycle'].map(group=>({group,label:group==='cycle'?'Cycle time':'MC List',ready:()=>!busy,importer:ingest})).concat({group:'sanct',label:'SAN2',ready:()=>!busy,importer:async(f,item)=>{await ingestSan(f,item);await refreshSan();loaded=false;lookupData=null;refreshTrendTabs();if(activeSheet!=='Commonality')await renderTrendSheet()}}),{label:'Commonality 자동 가져오기'});
// The two Meaning columns are the authoritative event mapping for W-165.
const rules=[
 ['Wafer Taping out','14','start','Wafer Back Side Grinding in','3','start',24],
 ['Wafer Back Side Grinding in','3','start','Wafer mount out','3','end',8],
 ['Wafer mount out & De-Taping','3','start','UV Irradiation in','10','start',48],
 ['UV Irradiation out','10','end','Flip Chip bonding in','441','start',336],
 ['Cap Solder Paste Printing in','25','start','Flip Chip Reflow out','441','end',8],
 ['Flip Chip Reflow out','441','end','Flux Cleaning out','451','end',8],
 ['Pre-plasma Cleaning Before Underfill out','94','end','Underfill Dispensing in','95','start',3],
 ['Pre-plasma Cleaning Before Underfill out','94','end','Underfill Dispensing out','95','end',4],
 ['Pre-baking Before Underfill out','67','end','Underfill Dispensing in','95','start',12],
 ['Underfill Dispensing in','95','start','Underfill Curing in','96','start',4],
 ['Pre-plasma Cleaning Before Molding out','87','end','Molding in','100','start',8],
 ['Pre-baking Before Molding out',null,null,'Molding in','100','start',24],
 ['Molding out','100','end','Post Mold Cure in','105','start',24],
 ['Post Mold Cure out','105','end','Strip Pre-treatment (Reflow) out',null,null,48],
 ['OSP Substrate Pre-treatment (Flux Clean) out',null,null,'Ball Placement in',null,null,16]
];
function eventTime(value){
 if(/^\d{4}-\d{2}-\d{2}$/.test(value))return Date.parse(value+'T00:00:00+09:00');
 return value?Date.parse(String(value).trim().replaceAll('/','-').replace(' ','T')+'+09:00'):NaN;
}
function specDetails(row){
 if(row.customer!=='MTK')return '';
 const meaning=(op,field)=>op?names[op]+' '+(field==='start'?'In':'Out'):null;
 const time=(op,field)=>op?windows.get(identity(row.customer,row.lot,op))?.[field]:null;
 const lines=rules.map(([startLabel,a,f,endLabel,b,g,limit])=>{
  const left=time(a,f),right=time(b,g),elapsed=(eventTime(right)-eventTime(left))/3600000;
  const valid=Number.isFinite(elapsed)&&elapsed>=0;
  let status='Meaning 미지정';
  if(a&&b)status=!Number.isFinite(elapsed)?'시각 미수집':elapsed<0?'시각 순서 확인':elapsed>limit?'상한 초과':'상한 이내';
  return [startLabel,meaning(a,f),endLabel,meaning(b,g),limit,left||null,right||null,valid?elapsed:null,status];
 });
 return '<details><summary>MTK W-165 · 구간별 Q time</summary>'+table(['시작 공정','Meaning','종료 공정','Meaning','상한 h','시작 시각','종료 시각','Q time h','Spec 판정'],lines)+'</details>';
}
function selectionStats(cohort,members){
 const ids=new Set(members.map(familyKey));
 const customers=new Set(members.map(row=>row.customer));
 const remaining=cohort.filter(row=>!ids.has(familyKey(row)));
 const summarize=runSummary;
 return {
  selected:summarize(members),
  all:summarize(remaining),
  own:summarize(remaining.filter(row=>customers.has(row.customer))),
  customers:[...customers].sort()
 };
}

const trendLabels={own:'동일 고객 유의차',all:'전체 고객 유의차',both:'두 기준 모두 유의차',normal:'기타 Lot'};
const comparisonKeys=['all','own','local'];
const isSignificant=result=>Number.isFinite(result?.p)&&result.p<.05;
function trendGrade(row){
 return isSignificant(row.own)?(isSignificant(row.all)?'both':'own'):(isSignificant(row.all)?'all':'normal');
}
function comparisonFill(row){
 const colors=comparisonKeys.filter(key=>isSignificant(row[key])).map(key=>'var(--'+key+'-tint)');
 if(colors.length<2)return colors[0]||'white';
 const stops=colors.map((color,i)=>color+' '+100*i/colors.length+'% '+100*(i+1)/colors.length+'%');
 return 'linear-gradient(90deg,'+stops.join(',')+')';
}
function linkLotDetails(panel,members){
 const gradeFor=trendGrade,labels=trendLabels;
 const scroller=panel.querySelector('.wrap'),rows=scroller.querySelectorAll('tbody tr');
 const caption=panel.querySelector('.active-lot'),halo=panel.querySelector('.lot-halo');
 const windowChart=halo?.ownerSVGElement,yieldChart=panel.querySelector('.yield-trend svg');
 const yieldScroll=panel.querySelector('.yield-trend-scroll');
 const yieldLabels=Array.from(panel.querySelectorAll('.yield-lot-label'));
 const charts=new Map();
 for(const svg of [windowChart,yieldChart].filter(Boolean)){
  charts.set(svg,Array.from(svg.querySelectorAll('.lot-point,.yield-point'),node=>({
   node,index:Number(node.dataset.member),x:Number(node.dataset.x),y:Number(node.dataset.y)
  })));
 }
 const lotIndices=new Map();
 const keys=members.map((row,index)=>{
  const lot=JSON.stringify([row.customer,C.norm(row.lot)]);
  if(!lotIndices.has(lot))lotIndices.set(lot,index);
  return lotIndices.get(lot);
 });
 const selected=new Set(),order=[...lotIndices.values()];
 function paint(){
  const rings=[];
  keys.forEach((key,i)=>{
   const active=selected.has(key);
   rows[i].classList.toggle('active-row',active);
   rows[i].setAttribute('aria-selected',active);
  });
  for(const [svg,points] of charts){
   for(const {node,index,x,y} of points){
    const active=selected.has(keys[index]);
    node.setAttribute('aria-pressed',active);
    if(active&&svg===windowChart)rings.push('M'+(x-8)+' '+y+'a8 8 0 1 0 16 0a8 8 0 1 0 -16 0');
   }
  }
  yieldLabels.forEach((label,i)=>label.setAttribute('aria-pressed',selected.has(keys[i])));
  if(halo)halo.setAttribute('d',rings.join(' '));
  const first=members[selected.values().next().value];
  if(!first)caption.textContent='';
  else if(selected.size===1)caption.textContent=first.lot+' · '+fmt(first.hours)+' h · '+labels[gradeFor(first)];
  else caption.textContent=selected.size+'개 Lot 선택 · '+Array.from(selected).slice(0,3).map(i=>members[i].lot).join(', ')+(selected.size>3?' 외 '+(selected.size-3)+'개':'');
 }
 function showRow(row){
  const area=scroller.getBoundingClientRect(),target=row.getBoundingClientRect();
  const top=area.top+scroller.querySelector('thead').getBoundingClientRect().height;
  if(target.top<top)scroller.scrollTop+=target.top-top;
  else if(target.bottom>area.bottom)scroller.scrollTop+=target.bottom-area.bottom;
 }
 function showYield(index){
  const label=yieldLabels[index];
  if(!label)return;
  const area=yieldScroll.getBoundingClientRect(),target=label.getBoundingClientRect();
  if(target.left<area.left)yieldScroll.scrollLeft+=target.left-area.left;
  else if(target.right>area.right)yieldScroll.scrollLeft+=target.right-area.right;
 }
 members.forEach((lot,i)=>{
  const row=rows[i],grade=gradeFor(lot);
  row.dataset.member=i;
  row.dataset.grade=grade;
  if(panel.classList.contains('window-selection'))row.style.setProperty('--comparison-row-fill',comparisonFill(lot));
  row.tabIndex=0;
  row.title=labels[grade];
  row.setAttribute('aria-label',lot.lot+' · '+labels[grade]);
 });
 let suppressClick=false;
 for(const [svg,points] of charts){
  svg.tabIndex=0;
  svg.addEventListener('keydown',event=>{
   if(event.target!==svg)return;
   if(bulkSelection(event,selected,order))paint();
  });
  let drag,box;
  function position(event){
   const p=svg.createSVGPoint();p.x=event.clientX;p.y=event.clientY;
   return p.matrixTransform(svg.getScreenCTM().inverse());
  }
  function bounds(a,b){
   return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)};
  }
  svg.addEventListener('pointerdown',event=>{
   suppressClick=false;
   const extend=event.ctrlKey||event.metaKey;
   if(event.button!==0||(!extend&&svg!==yieldChart))return;
   drag={id:event.pointerId,point:position(event),x:event.clientX,y:event.clientY,extend};
  });
  svg.addEventListener('pointermove',event=>{
   if(drag?.id!==event.pointerId)return;
   if(!box){
    if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
    svg.setPointerCapture(event.pointerId);
    box=document.createElementNS('http://www.w3.org/2000/svg','rect');
    box.setAttribute('fill','#1267ae25');box.setAttribute('stroke','#1267ae');
    box.style.pointerEvents='none';svg.append(box);
   }
   for(const [key,value] of Object.entries(bounds(drag.point,position(event))))box.setAttribute(key,value);
  });
  function finish(){box?.remove();box=null;drag=null;}
  svg.addEventListener('pointerup',event=>{
   if(drag?.id!==event.pointerId)return;
   if(box){
    const area=bounds(drag.point,position(event));
    if(!drag.extend){selected.clear();anchors.delete(selected);}
    const inside=points.filter(p=>p.x>=area.x&&p.x<=area.x+area.width&&p.y>=area.y&&p.y<=area.y+area.height);
    for(const p of inside)selected.add(keys[p.index]);
    if(inside.length){
     const first=inside[0].index;
     if(svg===windowChart)showYield(first);else showRow(rows[first]);
    }
    suppressClick=true;setTimeout(()=>{suppressClick=false},0);
    svg.focus({preventScroll:true});paint();
   }
   finish();
  });
  svg.addEventListener('pointercancel',finish);
  svg.addEventListener('pointerleave',()=>{if(!box)finish();});
 }
 function activate(event){
  if(suppressClick&&event.type==='click')return;
  const item=event.target.closest('[data-member]');
  if(!item)return;
  if(bulkSelection(event,selected,order)){paint();return;}
  if(event.type==='keydown'&&!['Enter',' '].includes(event.key))return;
  event.preventDefault();
  item.focus({preventScroll:true});
  const i=Number(item.dataset.member);
  const svg=item.ownerSVGElement,points=charts.get(svg);
  const point=points?.find(p=>p.node===item);
  if(point){
   // Centers under the same marker are indistinguishable at this plot scale.
   const hits=new Set(points.filter(other=>Math.hypot(point.x-other.x,point.y-other.y)<=5).map(p=>keys[p.index]));
   const remove=[...hits].every(key=>selected.has(key));
   if(event.shiftKey&&selected.has(anchors.get(selected))){
    togglePick(selected,keys[i],order,event);
    for(const key of hits)selected.add(key);
   }else{
    if(!event.ctrlKey&&!event.metaKey)selected.clear();
    for(const key of hits){if(remove)selected.delete(key);else selected.add(key);}
    if(remove)anchors.delete(selected);else anchors.set(selected,keys[i]);
   }
  }else togglePick(selected,keys[i],order,event);
  if(selected.has(keys[i])){
   if(svg)showRow(rows[i]);
   if(svg!==yieldChart)showYield(i);
  }
  paint();
 }
 panel.addEventListener('click',activate);
 panel.addEventListener('keydown',activate);
}

function yieldTrend(rows){
 const series=[
  {key:'Bump',label:'Bump',color:'#166bb1',symbol:'×',shape:'<path d="M-4 -4 4 4 M4 -4 -4 4" fill="none" stroke="currentColor" stroke-width="2.4"/>'},
  {key:'Assy',label:'Assy',color:'#00796c',symbol:'●',shape:'<circle r="4.5" fill="currentColor" stroke="white"/>'},
  {key:'FT',label:'Test',color:'#83459e',symbol:'▲',shape:'<path d="M0 -5 5 4 H-5 Z" fill="currentColor" stroke="white"/>'}
 ];
 const heading='<figcaption>Bump · Assy · Test Yield Trend</figcaption>';
 let min=Infinity,max=-Infinity;
 for(const row of rows)for(const {key} of series){
  const value=row.yields[key];
  if(!Number.isFinite(value))continue;
  min=Math.min(min,value);
  max=Math.max(max,value);
 }
 if(min===Infinity)return '<figure class="yield-trend">'+heading+'<p>표시할 Yield 데이터가 없습니다.</p></figure>';

 const low=Math.floor(Math.min(99,min)),high=Math.ceil(Math.max(100,max));
 const width=Math.max(650,rows.length*76+109),left=82,right=width-27,top=19,bottom=157;
 const x=index=>left+(index+.5)*(right-left)/rows.length;
 const y=value=>bottom-(value-low)*(bottom-top)/(high-low);
 const grid=Array.from({length:5},(_,i)=>{
  const value=low+(high-low)*i/4,yy=y(value);
  return '<path d="M'+left+' '+yy+' H'+right+'" stroke="#dce6f0"/>'
   +'<text x="'+(left-8)+'" y="'+(yy+4)+'" text-anchor="end">'+fmt(value)+'%</text>';
 }).join('');
 const labels=rows.map((row,index)=>{
  const xx=x(index),yy=bottom+14;
  const inTime=row.start||'—',label=row.customer+' '+row.lot+' · In time '+inTime;
  return '<text class="yield-lot-label" role="button" tabindex="0" aria-pressed="false" aria-label="'+esc(label)+'" data-member="'+index+'" x="'+xx+'" y="'+yy+'" text-anchor="end" transform="rotate(-35 '+xx+' '+yy+')">'
   +'<tspan x="'+xx+'">'+esc(row.lot)+'</tspan><tspan class="yield-in-time" x="'+xx+'" dy="13">'+esc(inTime)+'</tspan></text>';
 }).join('');
 const lines=series.map(({key,label,color,shape})=>{
  let path='',dots='',previous=false;
  rows.forEach((row,index)=>{
   const value=row.yields[key];
   if(!Number.isFinite(value)){previous=false;return;}
   const xx=x(index),yy=y(value);
   path+=(previous?' L':' M')+xx+' '+yy;
   const text=label+' Yield · '+row.customer+' '+row.lot+' · '+fmt(value)+'% · '+row.start;
   dots+='<g class="yield-point" role="button" tabindex="0" aria-pressed="false" aria-label="'+esc(text)+'" data-member="'+index+'" data-x="'+xx+'" data-y="'+yy+'" transform="translate('+xx+' '+yy+')" style="color:'+color+'"><title>'
    +esc(text)+'</title><circle r="9" fill="transparent"/><circle class="yield-ring" r="8" fill="none"/>'+shape+'</g>';
   previous=true;
  });
  return '<path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="2"/>'+dots;
 }).join('');
 const legend=series.map(({label,color,symbol})=>'<span><b class="yield-symbol" style="color:'+color+'">'+symbol+'</b> '+label+' %</span>').join('');
 return '<figure class="yield-trend">'+heading+'<div class="window-key">'+legend+'<span>In time (KST)</span></div><div class="yield-trend-scroll">'
  +'<svg role="group" aria-label="표의 Lot 순서별 Bump, Assy, Test 수율" viewBox="0 0 '+width+' 268" style="min-width:'+width+'px" font-size="12" fill="#475b70">'
  +grid+labels+lines+'</svg></div><small>Ctrl로 개별 선택 · 드래그로 범위 선택 · Esc로 선택 해제</small></figure>';
}

function selectionPanel(cohort,members,anchors=members,localPeers=null){
 const showLocal=localPeers!==null;
 const anchorIds=new Set(anchors.map(row=>row.id));
 const stats=selectionStats(cohort,anchors),first=anchors[0];
 const process=processLabel(first.process),machine=$('machine').value?first.machines[0]:'';
 const ownLabel=stats.customers.length===1?'동일 고객':'선택 고객';
 const title=[process,machine,stats.customers.join(' · ')].filter(Boolean).join(' / ');
 const reports=[...new Map(anchors.flatMap(row=>row.reports).map(report=>[report.id,report])).values()];
 const headers=['Customer','Lot','장비 #','In time','Window h','AVG All Cust h','AVG Same Cust h'];
 if(showLocal)headers.push('Select h');
 const localStats=showLocal?selectionStats(localPeers,anchors).all:null;
 const records=members.map(r=>[r.customer,r.lot,r.usedMachines.join(' · ')||'—',r.start,r.hours,r.all.peerMean,r.own.peerMean,
  ...(showLocal?[r.local.peerMean]:[]),...stages.map(stage=>r.yields[stage])]);
 records.push([stats.customers.join(' · '),'선택 그룹 평균 ('+stats.selected.n+' 작업)','—','—',stats.selected.mean,stats.all.mean,stats.own.mean,
  ...(showLocal?[localStats.mean]:[]),
  ...stages.map(stage=>stageYield(reports.filter(report=>report.metric===stage)))]);
 const cellContent=(value,index,column)=>{
  const row=members[index],text=esc(fmt(value));
  if(!row)return text;
  if((column===0||column===2)&&anchorIds.has(row.id))return '<span class="anchor-label">'+text+'</span>';
  const key=comparisonKeys[column-5];
  const comparison=column<headers.length?row[key]:null;
  if(!comparison)return text;
  const {p,peerMean}=comparison,significant=isSignificant(comparison);
  const verdict=significant?(row.hours>peerMean?' · 오래 걸림':' · 미리 나옴'):'';
  return text+'<small class="comparison-p comparison-'+key+(significant?' significant':'')+'">p '+esc(printP(p))+verdict+'</small>';
 };
 return '<section class="window-selection"><h4>'+esc(title)+'</h4>'
  +(showLocal&&!localPeers.some(row=>!anchorIds.has(row.id))?'<p>필터 조건에 맞는 주변 Lot이 없습니다.</p>':'')
  +'<div class="lot-layout">'
  +windowPlot(members,{...stats,local:localStats},ownLabel)
  +table([...headers,...stages.map(x=>x+' %')],records,cellContent)
  +'</div>'+yieldTrend(members)+'</section>';
}

function windowPlot(members,stats,ownLabel,trend=false){
 const labels=trendLabels;
 const gradeFor=trendGrade;
 const plotTitle=trend?'공정 In time별 Window time':'선택 및 전후 Lot · In time별 Window time';
 const points=members.map((row,i)=>({row,i,t:eventTime(row.start)})).filter(p=>Number.isFinite(p.t));
 if(!points.length)return '<figure class="window-plot"><figcaption>'+plotTitle+'</figcaption><p>In time 기록이 없습니다.</p><output class="active-lot" aria-live="polite"></output></figure>';
 const plotWidth=trend?910:660;
 const bounds={left:65,right:plotWidth-65,top:25,bottom:207};
 let low=Infinity,high=-Infinity,maxY=0;
 for(const {t,row} of points){low=Math.min(low,t);high=Math.max(high,t);maxY=Math.max(maxY,row.hours);}
 const padding=high===low?1800000:(high-low)*.05;
 const minTime=low-padding,maxTime=high+padding;
 const yMax=Math.max(.01,maxY,stats.all.mean||0,stats.own.mean||0,stats.local?.mean||0)*1.1;
 const x=t=>bounds.left+(t-minTime)/(maxTime-minTime)*(bounds.right-bounds.left);
 const y=h=>bounds.bottom-h/yMax*(bounds.bottom-bounds.top);
 const tickTime=t=>new Date(t+9*3600000).toISOString().slice(5,16).replace('T',' ');
 const refs=trend?[]:[
  {label:'전체 고객',stat:stats.all,color:'#7147aa',dash:'9 5'},
  {label:ownLabel,stat:stats.own,color:'#00796c',dash:'3 5'},
  ...(stats.local?[{label:'Select',stat:stats.local,color:'#b26012',dash:'5 4'}]:[])
 ];
 let marks='';
 for(let i=0;i<=4;i++){
  const h=yMax*i/4,yy=y(h);
  marks+='<path d="M'+bounds.left+' '+yy+' H'+bounds.right+'" stroke="#dde6ee"/><text x="56" y="'+(yy+4)+'" text-anchor="end">'+fmt(Number(h.toPrecision(3)))+'</text>';
 }
 const ticks=low===high?[low]:[low,(low+high)/2,high];
 for(const t of ticks)marks+='<text x="'+x(t)+'" y="228" text-anchor="middle">'+tickTime(t)+'</text>';
 for(const ref of refs)if(ref.stat.n)marks+='<path d="M'+bounds.left+' '+y(ref.stat.mean)+' H'+bounds.right+'" fill="none" stroke="'+ref.color+'" stroke-width="2" stroke-dasharray="'+ref.dash+'"/>';
 for(const {row,i,t} of points){
  const grade=gradeFor(row),label=row.lot+' · '+row.start+' · '+fmt(row.hours)+' h · '+labels[grade];
  const localMark=row.local?.p!=null&&row.local.p<.05?'<circle r="8" fill="none" stroke="#b26012" stroke-width="2"/>':'';
  marks+='<g class="lot-point" role="button" tabindex="0" aria-pressed="false" aria-label="'+esc(label)+'" data-grade="'+grade+'" data-member="'+i+'" data-x="'+x(t)+'" data-y="'+y(row.hours)+'" transform="translate('+x(t)+' '+y(row.hours)+')"><title>'
   +esc(label+' · 전체 p '+printP(row.all.p)+' / 고객 p '+printP(row.own.p)+(row.local?' / Select p '+printP(row.local.p):''))+'</title><circle r="9" fill="transparent"/>'+((grade==='all'||grade==='both')?'<path class="lot-dot diamond" d="M0 -6 6 0 0 6 -6 0Z"/>'+(grade==='both'?'<circle class="both-core" r="2.5" fill="#bb263e"/>':''):'<circle class="lot-dot" r="5"/>')+localMark+'</g>';
 }
 marks+='<path class="lot-halo" fill="none" stroke="#163b65" stroke-width="2" pointer-events="none"/>';
 const legend=refs.map(ref=>'<span><i style="color:'+ref.color+'"></i>'+ref.label+' 평균 '+fmt(ref.stat.mean)+' h ('+ref.stat.n+' 작업)</span>').join('');
 return '<figure class="window-plot"><figcaption>'+plotTitle+'</figcaption><svg role="group" aria-label="'+plotTitle+'" viewBox="0 0 '+plotWidth+' 258" font-size="13" fill="#475b70"><text x="12" y="17">시간 (h)</text>'
  +marks+'<text x="'+plotWidth/2+'" y="249" text-anchor="middle">In time (KST)</text></svg><div class="window-key"><span><b style="color:#156ebb">●</b> '+labels.normal+'</span><span><b class="own-key">●</b> '+labels.own+'</span><span><b class="all-key">◆</b> '+labels.all+'</span><span><b class="both-dot"></b> 두 기준 모두</span>'+(stats.local?'<span><b style="color:#b26012">○</b> Select 유의차</span>':'')+legend+'</div>'+(trend?'':'<small>전체 고객·동일 고객 비교는 조회 기간 기준입니다. 점선과 그룹 행 평균은 선택한 모 Lot의 작업을 제외합니다.</small>')+'<output class="active-lot" aria-live="polite"></output></figure>';
}

function renderProcessCard(card,rows,title){
 const result=(r,hours)=>Number.isFinite(r.p)?printP(r.p)+(r.p<.05?(r.peerMean<hours?' ↑':' ↓'):''):'—';
 const records=rows.map(r=>[r.customer,r.lot,r.device||'—',(r.usedMachines.join(' · ')||'—')+(r.machineParent?' (모 Lot '+r.machineParent+')':''),r.start,r.end,r.hours,result(r.all,r.hours),result(r.own,r.hours)]);
 const headers=['Customer','Lot','Device','장비 #','In time','Out time','Window (h)','전체 고객 p','동일 고객 p'];
 card.innerHTML='<h3>'+esc(title)+'</h3><div class="lot-layout">'+windowPlot(rows,{all:{},own:{}},'',true)+table(headers,records)+'</div>';
 linkLotDetails(card,rows);
}

let activeSheet='Commonality',trendRequest=0,trendObserver=null;
const standardCustomers=['MTK','BDR','MNT','SAN','SSO','MVL'];
const discoveredCustomers=new Set();
let sheetCustomers=standardCustomers;
function refreshTrendTabs(source=windows.values()){
 for(const row of source){
  const customer=sandiskCustomer(C.customer(row.customer));
  if(customer)discoveredCustomers.add(customer);
 }
 sheetCustomers=standardCustomers.concat([...discoveredCustomers].filter(c=>!standardCustomers.includes(c)).sort());
 const buttons=['Commonality','All',...sheetCustomers].map(name=>{
  const btn=document.createElement('button');
  btn.type='button';btn.textContent=name;btn.dataset.sheet=name;
  btn.setAttribute('aria-pressed',String(name===activeSheet));
  return btn;
 });
 $('trendTabs').replaceChildren(...buttons);
}
async function renderTrendSheet(){
 const seq=++trendRequest,customer=activeSheet,settings=comparisonSettings(),{from,to,direction,process,machine}=settings;
 trendObserver?.disconnect();
 const host=$('processTrends'),status=$('trendStatus');
 host.replaceChildren();host.classList.remove('process-browser');
 if(customer==='Commonality')return;
 $('trendScope').textContent=[process,machine].filter(Boolean).join(' · ');
 if(!from||!to||from>to){status.textContent='조회 기간을 확인하세요.';return;}
 status.textContent='공정 이력 조회 중…';
 try{
  const [,eq]=await Promise.all([ensureCycle(),Store.load().catch(e=>({records:[],error:'장비 조회 실패 · '+e.message}))]);
  if(seq!==trendRequest)return;
  refreshTrendTabs(eq.records);
  const groups=windowCohorts(mergedWindows(),eq.records,settings);
  const cards=new Map(),pending=new Map();
  let autoOpened=0;
  const observer='IntersectionObserver' in window?new IntersectionObserver(entries=>{
   if(seq!==trendRequest)return;
   for(const entry of entries){
    if(!entry.isIntersecting||!pending.has(entry.target))continue;
    observer.unobserve(entry.target);
    const {rows,title}=pending.get(entry.target);
    renderProcessCard(entry.target,rows,title);
    pending.delete(entry.target);
   }
  },{rootMargin:'300px 0px'}):null;
  trendObserver=observer;
  function mount(card,rows,title){
   if(card.children.length>1)return;
   if(observer){pending.set(card,{rows,title});observer.observe(card);}
   else renderProcessCard(card,rows,title);
  }
  const allSheet=customer==='All';
  const nav=document.createElement('nav'),content=document.createElement('div');
  if(allSheet){
   host.classList.add('process-browser');
   nav.className='process-picker';
   nav.setAttribute('aria-label','공정 목록');
   host.append(nav,content);
  }
  for(const source of [...groups.values()].sort((a,b)=>Store.compareProcesses(a[0].process,b[0].process)||a[0].machineUnit.localeCompare(b[0].machineUnit))){
   const rows=customer==='All'?source:source.filter(r=>r.customer===customer);
   if(!rows.length)continue;
   applyComparisons(source,direction);
   rows.sort((a,b)=>String(a.start).localeCompare(String(b.start))||a.lot.localeCompare(b.lot));
   const titleText=[processLabel(source[0].process),source[0].machineUnit].filter(Boolean).join(' / ');
   const card=document.createElement('section');card.className='card process-card';
   const title=document.createElement('h3');title.textContent=titleText;card.append(title);
   cards.set(card,rows);
   if(!allSheet){host.append(card);mount(card,rows,titleText);continue;}
   const button=document.createElement('button');
   button.type='button';button.textContent=titleText;button.setAttribute('aria-pressed','false');
   nav.append(button);
   function toggle(open){
    button.setAttribute('aria-pressed',String(open));
    if(!open){
     observer?.unobserve(card);pending.delete(card);card.remove();return;
    }
    content.append(card);mount(card,rows,titleText);
   }
   button.onclick=()=>toggle(button.getAttribute('aria-pressed')!=='true');
   if(rows.some(row=>trendGrade(row)!=='normal')){
    autoOpened++;
    toggle(true);
   }
  }
  if(allSheet&&autoOpened===0&&cards.size){
   const empty=document.createElement('p');
   empty.className='no-significant';empty.textContent='선택 기간에 유의차 공정이 없습니다. 왼쪽에서 공정을 선택할 수 있습니다.';
   content.before(empty);
   empty.style.gridColumn='2';empty.style.gridRow='1';
   content.style.gridColumn='2';content.style.gridRow='1';
   nav.addEventListener('click',()=>empty.hidden=content.childElementCount>0);
  }
  const count=allSheet?' · 유의차 공정 '+autoOpened+'개 자동 선택':'';
  status.textContent=(cards.size?cards.size+'개 공정'+count+' · 보정 p < 0.05 · ↑ 오래 걸림 / ↓ 미리 나옴':'이 기간에 완료된 공정 Window time이 없습니다.')+(eq.error?' · '+eq.error:'');
 }catch(error){if(seq===trendRequest)status.textContent='공정 이력 조회 실패 · '+error.message;}
}
$('trendTabs').onclick=event=>{
 const button=event.target.closest('button[data-sheet]');
 if(!button||button.dataset.sheet===activeSheet)return;
 activeSheet=button.dataset.sheet;
 const search=activeSheet==='Commonality';
 $('searchSheet').hidden=!search;$('trendSheet').hidden=search;
 for(const tab of $('trendTabs').children)tab.setAttribute('aria-pressed',String(tab===button));
 if(!search){
  for(const [shared,trend] of trendFields)$(trend).value=$(shared).value;
 }
 renderTrendSheet();
};
const trendFields=[['from','trendFrom'],['to','trendTo'],['direction','trendDirection']];
for(const [shared,trend] of trendFields)$(trend).addEventListener('change',()=>{
 $(shared).value=$(trend).value;
 clear();
 renderTrendSheet();
});
$('customer').addEventListener('change',()=>{
 const customer=sandiskCustomer(C.customer($('customer').value));
 if($('customer').dataset.lookupCustomer!==customer){
  $('process').value='';
  $('machine').value='';
  $('customer').dataset.lookupCustomer=customer;
 }
 lookup('');
});
refreshTrendTabs();
// Discover customers on page open without calculating trend charts.
ensureCycle().then(()=>{refreshTrendTabs();lookup('');}).catch(error=>{$('status').textContent=error.message;});
function discoverEquipmentCustomers(){
 return Store.load().then(result=>{
  lookupEquipment=result.records;
  refreshTrendTabs(result.records);
  lookup('');
 }).catch(console.warn);
}
discoverEquipmentCustomers();
window.addEventListener('qa-equipment-updated',discoverEquipmentCustomers);
