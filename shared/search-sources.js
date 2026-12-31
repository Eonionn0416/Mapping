import {extractMeta,findHeader} from '../apps/rel-schedule-alert/rel-parser.js?v=109';
import "../apps/daily-tracker/tracker-core.js?v=74";
import * as PCNCore from "../apps/rel-schedule-alert/pcn-core.js?v=35";
const C=QACatalog;
const store=name=>{const s=localStorage.getItem(name);if(!s)return [];const v=JSON.parse(s);if(!Array.isArray(v))throw Error(name+': 저장 형식 오류');return v;};
function localDB(name,store){return new Promise((resolve,reject)=>{const req=indexedDB.open(name);let created=false;req.onupgradeneeded=()=>{created=true;req.transaction.abort();};req.onerror=()=>created?resolve([]):reject(req.error);req.onsuccess=()=>{const db=req.result;if(!db.objectStoreNames.contains(store)){db.close();resolve([]);return;}const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>{db.close();resolve(r.result);};r.onerror=()=>{db.close();reject(r.error);};};});}
const sourceCustomer=f=>C.customer((String(f).match(/\b(MTK|MNT|AST|BDR|BTDR)/i)||[])[1]||'');
const row=C.makeRow,lotKey=value=>C.norm(value).replace(/\s+/g,'');
export async function collect(report){const all=[],states=[];let cloud;try{cloud=await import('./qa-cloud.js?v=85');}catch(e){cloud=null;}
async function run(name,fn){report(name+' 확인 중…');try{const rows=await fn();all.push(...rows);states.push({source:name,count:rows.length,status:'조회 완료'});}catch(e){states.push({source:name,count:null,status:'조회 실패: '+e.message});}}
const readHistory=async (kind,prefix='')=>(await import('./report-history.js?v=20261203-fast-progress')).history(kind,prefix);
await Promise.all([
run('QCT Trend',async()=>{
 const records=new Map();
 for(const report of (await readHistory('qaQctLoss')).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)))){
  for(const values of report.rows||[]){
   const [customer,,,device,lot]=values;
   if(!lot)continue;
   const key=JSON.stringify([customer,device,lot,values[8],values[9]]);
   if(String(values[5]??'').trim().toUpperCase()==='E'){records.delete(key);continue;}
   records.set(key,row('QCT Trend',key,{customer,devices:device,lots:lot,date:values[8]||report.date,
    status:'Yield Loss',summary:[device,lot,report.file].filter(Boolean).join(' · '),raw:{reportDate:report.date,file:report.file,values}}));
  }
 }
 return [...records.values()];
}),
run('Sandisk NBM',async()=>{
 const {latestLots}=await import('../apps/customer-reports/nbm-core.js?v=20261203-lot-commonality');
 return latestLots(await readHistory('qaSanInventory','nbm-')).map(r=>row('Sandisk NBM',r.wo,{
  customer:'SAN',devices:r.device,lots:r.wo,date:r.dbIn||r.reportDate,status:'NBM',
  summary:[r.source,r.totalYield==null?'':'Assy Yield '+r.totalYield+'%'].filter(Boolean).join(' · '),raw:r}));
}),
run('Sandisk Daily Yield',async()=>{
 const {mergeDaily,dailyPpm}=await import('../apps/mnt-yield-trend/daily-core.js?v=20261228');
 const reports=await readHistory('qaSanInventory','daily-');
 return mergeDaily(reports.filter(report=>report.kind==='daily').flatMap(report=>report.rows||[])).map(r=>row('Sandisk Daily Yield',r.id,{
  customer:'SAN',devices:r.device,lots:[r.lot,r.run],date:r.date,status:'Daily Yield',
  summary:[r.rates.assy==null?'':'Assy '+r.rates.assy.toFixed(2)+'%',dailyPpm(r)==null?'':'DPPM '+dailyPpm(r).toFixed(2)].filter(Boolean).join(' · '),raw:r
 }));
}),
run('Sandisk Inventory',async()=>{
 const reports=await readHistory('qaSanInventory');
 return reports.filter(r=>r.kind==='sip'||r.kind==='pcb').flatMap(report=>(report.rows||[]).map((values,index)=>{
  const pcb=report.kind==='pcb',item=values[pcb?0:1];
  return row('Sandisk Inventory',JSON.stringify([report.kind,report.date,report.file,index]),{
   customer:'SAN',devices:item,lots:pcb?[values[3],values[4]]:values[2],date:report.date,
   status:pcb?'PCB':'SIP',summary:[item,values[6]+' Qty',report.file].filter(Boolean).join(' · '),raw:{kind:report.kind,item,values}});
 }));
}),
run('Customer Hold',async()=>{
 const {episodes,dateOf}=await import('../apps/mes-hold/core.js');
 return episodes(await readHistory('qaMesHoldEvents')).map(r=>row('Customer Hold',
  JSON.stringify([r.customer,r.lot,r.start]),{customer:r.customer,devices:r.device,lots:r.lot,
   date:dateOf(r.start),status:r.end?'Released':'Hold',summary:[r.operation,r.reason||r.code].filter(Boolean).join(' · '),raw:r}));
}),
run('Cycle Time',async()=>{
 const {load}=await import('../apps/cycle-lot/data.js?v=20261231-cycle-status');
 const reports=await Promise.all([load(false),load(true)]);
 return reports.flatMap(records=>records.map(r=>row('Cycle Time',JSON.stringify([r.customer,r.lot,r.process,r.start]),{
  customer:r.customer,devices:r.device,lots:[r.lot,r.wafer],date:r.date,status:r.process,
  summary:[r.ct+' days',r.qty&&'Qty '+r.qty].filter(Boolean).join(' · '),raw:r})));
}),
]);
await run('Window time',async()=>{
 const eq=await import('./equipment-store.js?v=132');
 return (await eq.readCycleWindows()).map(r=>row('Window time',r.id,{customer:r.customer,devices:r.device,lots:[r.lot,r.lot.replace(/\s+\d{1,3}$/,'')],date:r.start,status:r.process,summary:[r.process,r.start,r.end,(r.hours??'—')+' h'].join(' · '),raw:r}));
});
await run('Machine List',async()=>{
 const eq=await import('./equipment-store.js?v=132'),result=await eq.load(true);
 if(result.error)states.push({source:'Machine List Firestore',status:result.error,count:null});
 return result.records.map(r=>row('Machine List',r.id+'|'+r.date,{customer:r.customer,lots:[r.lot,r.baseLot],date:r.date,status:r.process,summary:r.process+' · '+r.machines.join(' · '),raw:r}));
});
await run('MNT Yield',async()=>{
 const core=await import('../apps/mnt-yield-trend/core.js?v=102');
 const daily=await import('../apps/mnt-yield-trend/daily-core.js?v=20261216');
 const records=cloud?await cloud.rows(daily.dailyCollection):[];
 const weekly=core.merge(store('qa-mnt-yield-v1'),records.filter(r=>r.reportType!==daily.dailyType));
 const dailyRows=daily.mergeDaily(records.filter(r=>r.reportType===daily.dailyType));
 return [
  ...dailyRows.map(r=>row('MNT Yield',r.id,{customer:'MNT',devices:r.device,lots:[r.lot,r.run],date:r.date,status:'Daily Yield',summary:r.device+' · In '+(r.input??'—')+' · Out '+(r.output??'—')+' · Assy '+(r.rates.assy?.toFixed(2)??'—')+'% · DPPM '+(daily.dailyPpm(r)?.toFixed(2)??'—'),raw:r})),
  ...weekly.map(r=>row('MNT Yield',r.id,{customer:'MNT',devices:r.device,lots:[r.lot],date:r.date,status:'Weekly_CUST',summary:r.device+' · PK '+r.pk+' · LEAD '+r.lead+' · '+core.stages.map(([k,label])=>label+': '+(r.rates[k]??'—')+' / Qty '+(r.qty[k]??'—')).join(' · '),raw:r}))
 ];
});
await run('MNT PO',async()=>{await import('../apps/mnt-po-history/po-core.js?v=85');await import('../apps/mnt-po-history/initial-data.js?v=85');let rr=MNTPO.merge(MNTPOInitial,store('qa-mnt-po-v1'));if(cloud){try{rr=MNTPO.merge(rr,await cloud.rows('mntPORecords'));}catch(e){states.push({source:'MNT PO Firestore',status:'조회 실패: '+e.message,count:null});}}return rr.map(r=>row('MNT PO',r.id,{customer:'MNT',devices:r.device,lots:[r.lot,r.waferLot],date:r.date,status:r.process,summary:`${r.wo} · ${r.po} · ${r.quantity} ${r.quantityUnit} · ${r.file}`,raw:r}));});
await run('FA History (local)',async()=>{await import('../apps/fa-history/fa-core.js?v=38');await import('./fa-store.js?v=20261210-idb');await import('../apps/fa-history/initial-data.js?v=38');await FAStore.init(globalThis.FAInitial||[]);return FAStore.latest().map(faRow);});
await run('Austin',async()=>{const snaps=await localDB('AustinWipFtStatus','snapshots'),groups=new Map();
 if(cloud)try{
  const remote=await readHistory('qaAustinSnapshots'),versions=new Map(snaps.map(s=>[s.id,s]));
  for(const snapshot of remote)versions.set(snapshot.id,snapshot);
  snaps.splice(0,snaps.length,...versions.values());
 }catch(error){states.push({source:'Austin Firestore',count:null,status:'조회 실패: '+error.message});}for(const s of snaps.sort((a,b)=>a.stamp.localeCompare(b.stamp)))for(const r of s.rows){const k=s.type+'|'+r.id;groups.set(k,row('Austin',k,{customer:'AUSTIN',devices:r.device,lots:[r.lot,r.mark],date:s.date,status:s.type,summary:`${s.sheet} · ${r.qty??r.input??r.wafer??''}`,raw:{...r,reportType:s.type,reportDate:s.date,sourceFile:s.file}}));}return [...groups.values()];});
await run('NPI Status',async()=>store('qa-npi-sheets-v1').flatMap((g,i)=>(g.records||[]).map((r,j)=>row('NPI Status',i+'|'+j,{customer:g.customer,devices:[r.device,C.field(r.fields,['device','deviceno'])],lots:r.lot,status:r.status,summary:g.purpose,raw:r}))));
await run('MNT Hold (local)',async()=>store('mnt-hold-history-v1').map(r=>holdRow(r)));
await run('REL (local)',async()=>{const rr=store('relScheduleAlert.rows');return [...rr.map(relRow),...PCNCore.plans(rr).map(pcnRow)];});
await run('PCN (local)',async()=>store('relScheduleAlert.pcnHistory').map(pcnRow));
let trackerVersions=[];await run('Daily Tracker (local)',async()=>{trackerVersions=await localDB('QADailyTracker','versions');if(!trackerVersions.length&&localStorage.getItem('daily-tracker-seed-disabled-v1')!=='true'){await import('../apps/daily-tracker/initial-data.js?v=35');if(globalThis.DailyTrackerInitial)trackerVersions=[globalThis.DailyTrackerInitial];}return trackerRows(trackerVersions);});
if(cloud){
 await run('NPI Status (Firestore)',async()=>{
  const sheets=await cloud.loadNPI();
  for(let i=all.length-1;i>=0;i--)if(all[i].source==='NPI Status')all.splice(i,1);
  return sheets.flatMap((g,i)=>(g.records||[]).map((r,j)=>row('NPI Status',i+'|'+j,{
   customer:g.customer,devices:r.device,lots:r.lot,status:r.status,summary:g.purpose,raw:r
  })));
 });
 await run('FA History (Firestore)',async()=>{const service=await import('./fa-service.js?v=20261210-idb');const result=await service.load();if(result.failed)throw Error(result.failed+'개 FA Revision 조회 실패');for(let i=all.length-1;i>=0;i--)if(all[i].source==='FA History')all.splice(i,1);return FAStore.latest().map(faRow);});
 for(const [name,col]of [['MTK Assy','yieldSummaryTapRaw'],['MTK OS','osComparisonRaw'],['MTK Bin','binInformationRaw']])await run(name,async()=>(await cloud.rows(col)).map(r=>row(name,r.id,{customer:'MTK',devices:[r.device,r.lead,r.leadId],lots:[r.sckInputLotNo,r.lotId,r.mtkMoLot,r.ftLotNo,r.batchNo1,r.batchNo2,r.batchNo3],date:r.sod||r.inputDate||r.reportMonth,summary:`In ${r.inQty??r.osInQty??''} / Out ${r.outQty??r.osOutQty??''}`,raw:r})));
 await run('MNT VM',async()=>(await cloud.rows('mntVMYieldRecords')).map(r=>row('MNT VM',r.id,{
  customer:'MNT',devices:r.device,lots:[r.lot,r.custLot,r.waferLot],date:r.date,status:'VM Yield',
  summary:['In '+(r.input??'—'),'Out '+(r.output??'—')].join(' · '),raw:r})));
 await run('MNT CPK',async()=>(await cloud.rows('mntCpkTrendRaw')).map(r=>row('MNT CPK',r.id,{
  customer:'MNT',devices:[r.device,r.product],date:r.reportMonth,status:r.reportType||'BUMP',
  summary:[r.process,r.characteristics||r.item,r.cpk==null?'':'CPK '+r.cpk,r.ppk==null?'':'PPK '+r.ppk].filter(Boolean).join(' · '),raw:r})));
 await run('CSR Gap',async()=>{
  const latest=(await cloud.rows('csrVersions')).sort((a,b)=>String(b.savedAtText).localeCompare(String(a.savedAtText)))[0];
  if(!latest)return [];
  const parts=(await cloud.chunks('csrVersions',latest.digest,'chunks')).sort((a,b)=>a.index-b.index);
  const payload=parts.map(p=>p.data).join('');
  if(parts.length!==latest.chunkCount||await cloud.hash(payload)!==latest.digest)throw Error('CSR 저장본 검증 실패');
  return JSON.parse(payload).records.map(r=>row('CSR Gap',r.key,{customer:'MTK',date:r.values[0],status:r.values[4],
   summary:[r.values[1],r.values[2],'Rev '+r.values[3],r.values[7],r.values[9]].filter(Boolean).join(' · '),raw:r}));
 });
 await run('REL (Firestore)',async()=>{const rr=await cloud.rows('relScheduleRaw');return [...rr.map(relRow),...PCNCore.plans(rr).map(pcnRow)];});
 await run('PCN (Firestore)',async()=>(await cloud.rows('pcnHistories')).map(pcnRow));
 await run('Daily Tracker (Firestore)',async()=>{const remote=await cloud.rows('dailyTrackerVersions'),map=new Map(trackerVersions.map(v=>[v.id,v]));for(const v of remote)if(!map.get(v.id)?.payload)map.set(v.id,{...v,payload:await cloud.loadTracker(v)});trackerVersions=[...map.values()];const result=trackerRows(trackerVersions);for(let i=all.length-1;i>=0;i--)if(all[i].source==='Daily Tracker')all.splice(i,1);return result;});
 await run('MNT Hold (Firestore)',async()=>(await cloud.rows('mntHoldLotEvents')).map(r=>holdRow(JSON.parse(r.event))));
 await run('AI/BI DB',async()=>(await cloud.rows('aibiDocuments')).map(r=>row('AI/BI DB',r.id,{customer:r.customer,devices:r.devices||r.device,lots:r.lots||[],ai:r.number+' ('+r.revision+')',date:r.updatedAtText?.slice(0,10),status:r.kind+' Rev '+r.revision,summary:r.file,raw:r})));
 await run('2DID Mapping',async()=>{const histories=await cloud.rows('mappingHistories'),out=[];for(const h of histories){const chunks=await cloud.chunks('mappingHistories',h.id,'rowChunks'),rr=chunks.flatMap(c=>c.rows||[]),groups=new Map();for(const r of rr){const customer=C.field(r,['customer','cust']),lot=C.field(r,['lot','lotno','lotid','waferlot','scklot','scklotno','customerlot']),device=C.field(r,['device','deviceno','product','partnumber']);const k=JSON.stringify([customer,device,lot]);if(!groups.has(k))groups.set(k,{customer,device,lot,count:0,sample:r});groups.get(k).count++;}for(const [k,g]of groups)out.push(row('2DID Mapping',h.id+'|'+k,{customer:g.customer,devices:g.device,lots:g.lot,date:h.createdAtText,summary:`${h.title||h.snapshot?.sourceFileName||''} · ${g.count} die · Soft Bin: ${h.softBin||'미기재'} · Fail mode: ${h.failMode||'미기재'} · Limit: ${h.limit||'미기재'} · Comment: ${h.comment||'—'}`,status:h.ft,raw:{historyId:h.id,history:h,sample:g.sample,count:g.count}}));}return out;});
}else states.push({source:'Firestore',count:null,status:'연결 모듈 로드 실패 · 로컬 데이터만 조회됨'});
const map=new Map();for(const r of all){const source=r.source.replace(/ \((local|Firestore)\)/,'');map.set(source+'|'+r.id,{...r,source});}await enrichRelSearch([...map.values()],states);return {rows:groupRelRows([...map.values()]),states};
}
function relRow(r){return row('REL',r.dedupeKey||r.id,{customer:sourceCustomer(r.sourceFileName),devices:[r.device,...(r.planDevices||[])],lots:r.planLots||[],ai:r.aiNo,date:r.dateOut,status:r.status,summary:`${r.changeFrom||r.changeTo?'PCN':'Reliability'} · ${r.sheetName} · ${r.relItem}`,raw:r});}
export function groupRelRows(rows){
 const result=[],groups=new Map(),values=v=>Array.isArray(v)?v.flatMap(values):String(v??'').split(/[\r\n,;]+/).map(x=>x.trim()).filter(Boolean),unique=v=>[...new Set(v.filter(Boolean))];
 for(const r of rows){if(r.source!=='REL'){result.push(r);continue;}const raw=r.raw||{},number=C.norm(raw.relNo),key=JSON.stringify([r.customer,number||[raw.sourceFileName,raw.sheetName].join('|')]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
 for(const [key,items] of groups){const first=items[0],raw=first.raw||{},records=items.map(r=>r.raw),dates=unique(items.map(r=>r.date)).sort(),statuses=unique(items.map(r=>r.status)),titles=unique(records.map(r=>r.planTitle||r.sheetName));
  result.push(row('REL','rel-group:'+key,{customer:first.customer,devices:unique(items.flatMap(r=>r.devices)),lots:unique(records.flatMap(r=>values(r.planLots))),ai:unique(items.flatMap(r=>values(r.ai))).join(', '),date:dates.length>1?dates[0]+' ~ '+dates.at(-1):dates[0]||'',status:statuses.join(' / '),summary:[raw.relNo?'Rel.# '+raw.relNo:'Rel.# 미기재',...titles].join(' · '),searchText:JSON.stringify(records),raw:{...raw,relNo:raw.relNo||'',records}}));
 }
 return result;
}
function holdRow(r){return row('MNT Hold',r.id,{customer:'MNT',devices:[r.device,C.field(r.fields,['device','deviceno'])],lots:r.lot,date:r.date||r.sheetNumber,status:r.status,summary:r.reason||r.comment||r.mailText,raw:r});}
export function related(rows,q){const direct=rows.filter(r=>C.matches(r,q)),lots=new Set(direct.flatMap(r=>r.lots.map(lotKey))),ais=new Set(direct.filter(r=>r.ai).map(r=>C.norm(C.revisionInfo(r.ai).number)));const found=new Map(direct.map(r=>[r.source+'|'+r.id,r]));for(const r of rows)if(r.lots.some(l=>lots.has(lotKey(l)))&&(!q.customer||!r.customer||C.customer(r.customer)===C.customer(q.customer))&&(!q.device||!r.devices.length||r.devices.some(d=>C.norm(d).includes(C.norm(q.device))))&&(!q.lot||r.lots.some(l=>q.exactLot!==false?lotKey(l)===lotKey(q.lot):lotKey(l).includes(lotKey(q.lot)))))found.set(r.source+'|'+r.id,r);for(const r of rows)if(r.source==='AI/BI DB'&&ais.has(C.norm(C.revisionInfo(r.ai).number)))found.set(r.source+'|'+r.id,r);return [...found.values()];}
export function link(r){const paths={'QCT Trend':'customer-reports','Sandisk NBM':'customer-reports','Sandisk Inventory':'customer-reports','Customer Hold':'mes-hold','MNT VM':'mnt-yield-trend','MNT CPK':'mnt-cpk-trend','CSR Gap':'csr-gap','Window time':'commonality','Machine List':'commonality','MNT Yield':'mnt-yield-trend','MNT PO':'mnt-po-history','Austin':'austin-wip-ft-status','NPI Status':'npi-status','MNT Hold':'mnt-hold-list','REL':'rel-schedule-alert','AI/BI DB':'ai-bi-comparison','2DID Mapping':'2did-mapping','MTK Assy':'mtk-yield-trend','MTK OS':'mtk-yield-trend','MTK Bin':'mtk-yield-trend','PCN':'rel-schedule-alert','Daily Tracker':'daily-tracker','FA History':'fa-history'};const q=new URLSearchParams({qaLot:r.lots[0]||'',qaRecord:r.id,qaSource:r.source});if(r.source==='QCT Trend'){q.set('report','qct');q.set('qaTab',r.lots.length?'lot':'qct');}
if(r.source==='Cycle Time'){if(r.customer==='SAN2')q.set('san2','1');q.set('qaDate',r.date);return '../cycle-lot/?'+q;}
if(r.source==='Sandisk Daily Yield'){q.set('qaTab','lotcommon');return '../customer-reports/?'+q;}
if(r.source==='Sandisk NBM')q.set('qaTab','lotcommon');
if(r.source==='Sandisk Inventory'){q.set('qaTab',r.raw.kind);q.set('qaItem',r.raw.item);q.set('qaDate',r.date);}
if(r.devices[0])q.set('qaDevice',r.devices[0]);
if(r.source==='CSR Gap')q.set('qaSpec',r.raw.values[1]);
if(r.ai)q.set('ai',r.ai);if(r.source==='REL'&&r.raw.dedupeKey)q.set('qaRecord',r.raw.dedupeKey);if(r.source==='FA History')q.set('qaFA',r.raw.versionId);if(r.source==='PCN')q.set('qaPCN',r.raw.sheetName||r.raw.title);if(r.source==='Daily Tracker'){q.set('qaTitle',r.raw.title);q.set('qaVersion',r.raw.versionId);}if(r.source==='Austin')q.set('qaType',r.raw.reportType);if(r.source==='2DID Mapping')q.set('qaHistory',r.raw.historyId);return '../'+paths[r.source]+'/?'+q;}

function trackerRows(versions){const latest=new Map(),records=new Map();for(const v of versions)if(!latest.has(v.series)||latest.get(v.series).savedAtText<v.savedAtText)latest.set(v.series,v);for(const v of versions.sort((a,b)=>a.savedAtText.localeCompare(b.savedAtText)))for(const original of v.payload?.records||[]){const r={...original,...globalThis.TrackerCore.identifiers(original)};const current=latest.get(v.series)?.id===v.id;records.set(v.series+'|'+r.id,row('Daily Tracker',v.id+'|'+r.id,{customer:r.customer,devices:r.devices,lots:r.lots,ai:r.ai,date:r.dueDate||r.startDate,status:r.state+(current?'':' · 과거 Revision'),summary:r.title+' · '+r.body,searchText:JSON.stringify(r),raw:{...r,versionId:v.id,series:v.series,sourceFile:v.file,savedAtText:v.savedAtText}}));}return [...records.values()];}
function pcnRow(p){return row('PCN',p.historyKey||p.id,{customer:p.customer,devices:p.devices,lots:p.lots,ai:p.aiNo,date:p.date,status:p.status,summary:p.title+' · From: '+p.changeFrom+' → To: '+p.changeTo,raw:p});}

function faRow(v){const r=v.record;return row('FA History',v.id,{customer:r.customer,devices:r.devices,lots:r.lots,date:r.date,status:r.status,summary:r.mode+' · '+r.sampleQtyText+' · '+r.fields.background+' · '+r.units.map(u=>u.failPin+' '+Object.values(u.results||{}).join(' ')).join(' / '),raw:{...r,versionId:v.id,requestId:v.requestId,revision:v.revision}});}

async function enrichRelSearch(rows,states){
 const rel=rows.filter(r=>r.source==='REL'&&!r.raw?.planT0Results?.length);
 if(!rel.length||!globalThis.XLSX)return;
 const files=new Set(rel.map(r=>r.raw.sourceFileName).filter(Boolean));
 const {fileCache}=await import('../apps/rel-schedule-alert/rel-file-cache.js');
 for(const file of files){try{
  const cached=await fileCache(file);if(!cached?.buffer)continue;
  const wb=XLSX.read(cached.buffer,{type:'array'}),meta=new Map();
  for(const name of wb.SheetNames){const matrix=XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,defval:''}),header=findHeader(matrix);if(header)meta.set(name,extractMeta(matrix,header.rowIndex));}
  for(const record of rel.filter(r=>r.raw.sourceFileName===file)){const m=meta.get(record.raw.sheetName);if(m)record.raw={...record.raw,planT0Results:m.t0Results,changeFrom:record.raw.changeFrom||m.changeFrom||'',changeTo:record.raw.changeTo||m.changeTo||''};}
 }catch(e){states.push({source:'REL 검색 보완 · '+file,count:null,status:'최신 REL 파일을 다시 가져오세요: '+e.message});}}
}
