import {rows} from '../../shared/qa-cloud.js';
import {history} from '../../shared/report-history.js?v=20261203-fast-progress';
import {nbmYieldRecords} from '../customer-reports/nbm-core.js?v=20261203-lot-commonality';
import {norm,day,baseLot,customer} from '../../shared/equipment-core.js?v=118';
import '../../apps/austin-wip-ft-status/core.js';
import {dailyType,sanDailyType,dailyCollection,mergeDaily,defectQty} from '../mnt-yield-trend/daily-core.js?v=20261228';
import {stageFlows} from '../mnt-yield-trend/core.js?v=102';
const noteTime=v=>{const t=String(v??'').trim(),m=t.match(/^(20\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);return m?m[1]+'-'+m[2]+'-'+m[3]+' '+m[4]+':'+m[5]+':'+m[6]:day(t);};
const num=v=>v==null||v===''?null:Number.isFinite(+v)?+v:null,rate=(o,i)=>num(o)!==null&&num(i)>0?+o/+i*100:null;
async function austin(){return new Promise((ok,no)=>{const r=indexedDB.open('AustinWipFtStatus');r.onupgradeneeded=()=>{r.transaction.abort();ok([]);};r.onerror=()=>r.error?.name==='AbortError'?ok([]):no(r.error);r.onsuccess=()=>{const d=r.result;if(!d.objectStoreNames.contains('snapshots')){d.close();ok([]);return;}const q=d.transaction('snapshots').objectStore('snapshots').getAll();q.onsuccess=()=>{d.close();ok(q.result)};q.onerror=()=>{d.close();no(q.error)};};});}
const yieldCache=new Map();
export function preferDaily(exact,parent){
 const isDaily=row=>[dailyType,sanDailyType].includes(row.reportType)&&row.yield!=null;
 const daily=exact.filter(isDaily);
 if(daily.length)return daily;
 const inherited=parent.filter(isDaily);
 return inherited.length?inherited.map(row=>({...row,parent:true})):null;
}

function addDaily(add,customer,reports){
 add(customer,'Assy',mergeDaily(reports).filter(row=>row.outputDate&&row.rates.assy!=null),row=>({
  lot:row.lot,aliases:[row.run].filter(Boolean),device:row.device,date:row.outputDate,time:row.outputDate,
  dateBasis:'S31 Out',yield:num(row.rates.assy),input:row.input,output:row.output,defects:row.defects,
  reject:row.reportedDefects?defectQty(row):null,defectNote:customer+' Daily Yield · S31 Out',reportType:row.reportType
 }));
}

async function mntYield(add){
 const records=await rows(dailyCollection);
 addDaily(add,'MNT',records.filter(row=>row.reportType===dailyType));
 const weekly=records.filter(row=>row.reportType!==dailyType);
 for(const [key,label] of [['second','2nd'],['third','3rd'],['evi','EVI'],['assy','Assy'],['cumm','CUMM']]){
  add('MNT',label,weekly,row=>({
   lot:row.lot,device:row.device,date:row.date,time:noteTime(row.note||row.date),dateBasis:'NOTE',
   yield:num(row.rates?.[key]),input:row.qty ? stageFlows(row)[key][0] : null,output:num(row.qty?.[key]),reportType:'weeklyCust'
  }));
 }
}
export async function loadYields(selectedCustomer='',onProgress=()=>{},force=false){
const requested=customer(selectedCustomer),scope=['ALL','전체',''].includes(requested)?'':requested==='SAN2'?'SAN':requested;
if(force)yieldCache.clear();if(yieldCache.has(scope)){onProgress(1);return yieldCache.get(scope);}
const all=[],errors=[];const add=(c,metric,rs,convert)=>{for(const r of rs){const v=convert(r);if(!v.lot||!v.device)continue;all.push({...v,customer:c,metric,source:r.sourceFileName||r.file||'',id:JSON.stringify([c,metric,norm(v.device),norm(v.lot),v.date,v.reportType])});}};
const jobs=[['MTK Assy',async()=>add('MTK','Assy',await rows('yieldSummaryTapRaw'),r=>({lot:r.sckInputLotNo,aliases:[r.sckInputLotNo,r.ftLotNo].filter(Boolean),device:r.device,date:day(r.sod),time:day(r.sod),dateBasis:'SOD',defects:mtkDefects(r),yield:num(r.assyYield),input:num(r.inQty),output:num(r.outQty)??num(r.shipQtyK)}))],['MTK OS',async()=>add('MTK','OS',await rows('osComparisonRaw'),r=>({lot:r.lotId,device:r.device,date:day(r.inputDate||r.inputTime),yield:num(r.totalOsRej)!==null&&num(r.testQty)>0?(r.testQty-r.totalOsRej)/r.testQty*100:null,input:num(r.testQty),output:num(r.totalOsRej)!==null&&num(r.testQty)!==null?r.testQty-r.totalOsRej:null}))],['MTK FT',async()=>add('MTK','FT',await rows('binInformationRaw'),r=>({lot:r.lotId,aliases:[r.lotId,r.custRunId].filter(Boolean),device:r.custDevice,date:day(r.ftInDate||r.reportDate),defects:Object.fromEntries([2,3,4,5,6,36].map(b=>['BIN '+b,num(r['bin'+b])])),yield:rate(r.outQty,r.inQty),input:num(r.inQty),output:num(r.outQty)}))],['MNT Yield',()=>mntYield(add)],['MNT VM',async()=>add('MNT','VM',await rows('mntVMYieldRecords'),r=>({lot:r.lot,aliases:[r.lot,r.custLot,r.waferLot].filter(Boolean),device:r.device,date:r.date,yield:rate(r.output,r.input),input:num(r.input),output:num(r.output)}))],['Austin',async()=>{
 const results=await Promise.allSettled([austin(),history('qaAustinSnapshots')]);
 for(const [index,result] of results.entries())if(result.status==='rejected')errors.push('Austin '+(index?'Firestore':'Local')+': '+result.reason.message);
 const snapshots=globalThis.AustinCore.merge(...results.map(result=>result.status==='fulfilled'?result.value:[]));
 const links=austinAssyRuns(snapshots);
 for(const [type,label] of [['bumpYield','Bump'],['assyYield','Assy'],['ftYield','FT']]){
  add('BDR',label,austinLots(AustinCore.yieldRows(snapshots,type,'9999-12-31'),type),r=>{
   const related=type==='bumpYield'?links.get(austinWaferKey(r)):null;
   const direct=r.assyLot&&related?.has(baseLot(r.assyLot))?baseLot(r.assyLot):null;
   const linked=direct||(related?.size===1?[...related][0]:null);
   return {lot:r.mark||r.lot,aliases:[r.lot,r.mark,r.assyLot,linked].filter(Boolean),
    device:r.device,date:r.date,time:r.date,defects:r.defects,reject:r.reject,
    dateBasis:type==='ftYield'?'Test out Time':'Close Date',
    yield:type==='bumpYield'&&num(r.yieldValue)!==null?r.yieldValue*100:rate(r.output,r.input),
    input:num(r.input),output:num(r.output)};
  });
 }
}]];
function austinWaferKey(row){
 const device=norm(row.device).match(/^(BT\d+[A-Z]\d+)/)?.[1]||norm(row.device);
 return JSON.stringify([device,baseLot(row.lot)]);
}
function austinAssyRuns(snapshots){
 const links=new Map();
 const source=snapshots.filter(s=>s.type==='assy').flatMap(s=>s.rows);
 source.push(...AustinCore.yieldRows(snapshots,'assyYield','9999-12-31'));
 for(const row of source){
  const run=baseLot(row.assyLot||row.mark);
  if(!row.lot||!row.device||!run)continue;
  const key=austinWaferKey(row);
  if(!links.has(key))links.set(key,new Set());
  links.get(key).add(run);
 }
 return links;
}

jobs.push(['Sandisk Daily Yield',async()=>addDaily(add,'SAN',(await history('qaSanInventory','daily-')).flatMap(report=>report.rows))]);
 jobs.push(['Sandisk NBM',async()=>all.push(...nbmYieldRecords(await history('qaSanInventory','nbm-')))]);
const chosen=jobs.filter(([name])=>!scope||({MTK:'MTK',MNT:'MNT',Austin:'BDR',Sandisk:'SAN'}[name.split(' ')[0]]===scope));let done=0;onProgress(0);
await Promise.all(chosen.map(async([name,fn])=>{try{await fn();}catch(e){errors.push(name+': '+e.message);}finally{onProgress(++done/(chosen.length||1));}}));onProgress(1);
const dedup=new Map();for(const r of all)if(r.yield!==null&&r.yield>=0&&(r.yield<=100||[dailyType,sanDailyType].includes(r.reportType))){const key=JSON.stringify([r.customer,r.metric,norm(r.device),norm(r.lot),r.reportType]);if(!dedup.has(key)||(r.time||r.date)>(dedup.get(key).time||dedup.get(key).date))dedup.set(key,r);}const result={records:[...dedup.values()],errors};if(!errors.length)yieldCache.set(scope,result);return result;}

function austinLots(rows,type){const map=new Map();for(const r of rows){const key=JSON.stringify([r.device,r.lot,r.mark,r.date]);if(!map.has(key))map.set(key,{...r,input:0,output:0,weighted:0,reject:0,defects:{}});const g=map.get(key);for(const [mode,qty] of Object.entries(r.defects||{}))g.defects[mode]=(g.defects[mode]||0)+(num(qty)||0);g.input+=r.input||0;g.output+=r.output||0;g.reject+=r.reject||0;g.weighted+=(r.yieldValue||0)*(r.input||0);}return [...map.values()].map(r=>({...r,yieldValue:r.input?r.weighted/r.input:null}));}

function mtkDefects(row){
 const result={};
 for(let i=1;i<=5;i++){
  const mode=row['top'+i],qty=num(row['qty'+i]);
  if(mode&&qty>0)result[mode]=(result[mode]||0)+qty;
 }
 return result;
}
