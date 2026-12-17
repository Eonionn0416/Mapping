export const normalizedLot = value=>String(value??'').toUpperCase().replace(/\s+/g,'');
const customerKey = value=>{
 const key=normalizedLot(value);
 if(['AST','AUSTIN','BDR','BTDR'].includes(key))return 'BDR';
 if(key==='MSL')return 'MTK';
 return key;
};
const list = value=>(Array.isArray(value)?value:[value]).flatMap(item=>String(item??'').split(/[,;\r\n]+/));
const lotField = name=>['LOT','LOTNO','LOTID','LOTNUMBER'].includes(normalizedLot(name).replace(/[^A-Z0-9]/g,''));

export function trackerLots(record){
 const raw=Object.entries(record.fields||{}).filter(([name])=>lotField(name)).flatMap(([,value])=>list(value));
 if(!raw.some(value=>normalizedLot(value)))return record.lots||[];
 return raw.flatMap(value=>{
  const parts=value.trim().split(/\s+/);
  const complete=parts.every(part=>/^(?:[A-Z]+\d{6,}|\d{7,}|[A-Z0-9]{3,}\.\d+[A-Z0-9-]*)$/i.test(part));
  return complete?parts:[value];
 });
}

export function lotIndex(entries){
 const index=new Map();
 for(const entry of entries){
  for(const lot of new Set(list(entry.lots).map(normalizedLot).filter(Boolean))){
   if(!index.has(lot))index.set(lot,[]);
   index.get(lot).push(entry);
  }
 }
 return (lots,customer)=>[...new Set(list(lots).flatMap(value=>index.get(normalizedLot(value))||[]))]
  .filter(entry=>!customer||!entry.customer||customerKey(customer)===customerKey(entry.customer));
}

export function latestBy(entries,field){
 const result=new Map();
 for(const entry of entries){
  const key=entry[field];
  const previous=result.get(key);
  if(!previous||String(entry.savedAtText||'')>String(previous.savedAtText||'')||
   (entry.savedAtText===previous.savedAtText&&Number(entry.revision||0)>Number(previous.revision||0)))result.set(key,entry);
 }
 return [...result.values()];
}

function localDailyVersions(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('QADailyTracker',1);
  let absent=false;
  request.onupgradeneeded=()=>{absent=true;request.transaction.abort();};
  request.onerror=()=>absent?resolve([]):reject(request.error);
  request.onsuccess=()=>{
   const database=request.result,transaction=database.transaction('versions','readonly');
   const read=transaction.objectStore('versions').getAll();
   transaction.oncomplete=()=>{database.close();resolve(read.result);};
   transaction.onerror=()=>{database.close();reject(transaction.error);};
  };
 });
}

export async function ongoingDaily(cloud){
 const [local,remote]=await Promise.allSettled([localDailyVersions(),cloud.rows('dailyTrackerVersions')]);
 const versions=new Map((local.value||[]).map(version=>[version.id,version]));
 for(const meta of remote.value||[])versions.set(meta.id,{...versions.get(meta.id),...meta});
 if(!versions.size&&remote.status==='rejected')throw remote.reason;
 if(!versions.size&&localStorage.getItem('daily-tracker-seed-disabled-v1')!=='true'){
  await import('../apps/daily-tracker/initial-data.js?v=35');
  const seed=globalThis.DailyTrackerInitial;
  if(seed)versions.set(seed.id,seed);
 }
 const records=await Promise.all(latestBy(versions.values(),'series').map(async version=>{
  const payload=version.payload||await cloud.loadTracker(version);
  return (payload.records||[]).filter(entry=>entry.state==='On going'&&!entry.hidden)
   .map(entry=>({...entry,lots:trackerLots(entry),versionId:version.id}));
 }));
 return records.flat();
}
