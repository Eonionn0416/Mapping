(function(root){
'use strict';const KEY='qa-fa-history-v1',norm=v=>String(v??'').toUpperCase().replace(/\s+/g,''),copy=v=>JSON.parse(JSON.stringify(v));let versions=[];
function validate(v){if(!v?.id||!v.requestId||!v.record||v.record.schema!==1||!Array.isArray(v.record.lots)||!Array.isArray(v.record.units)||!Array.isArray(v.record.summaries))throw Error('FA 이력 형식 오류');return v;}
const CHANGE_KEY='qa-fa-history-changed-v2';
let database;
function db(){
 if(!database)database=new Promise((resolve,reject)=>{
  const request=indexedDB.open('QAFAHistory',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('versions',{keyPath:'id'});
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 }).catch(error=>{database=null;throw error;});
 return database;
}
async function transact(mode,apply){
 const connection=await db();
 return new Promise((resolve,reject)=>{
  const tx=connection.transaction('versions',mode);
  const store=tx.objectStore('versions');
  apply?.(store);
  const request=store.getAll();
  tx.oncomplete=()=>{versions=request.result.map(validate);resolve(versions);};
  tx.onabort=()=>reject(tx.error||Error('FA 이력 저장이 중단되었습니다.'));
 });
}
function notify(){
 try{localStorage.setItem(CHANGE_KEY,Date.now()+':'+Math.random());}catch{}
}
async function reload(){
 const legacy=localStorage.getItem(KEY);
 if(legacy===null)return transact('readonly');
 const data=JSON.parse(legacy);
 if(!Array.isArray(data))throw Error('FA 저장 형식 오류');
 data.forEach(validate);
 const next=await transact('readwrite',store=>data.forEach(v=>store.put(v)));
 if(localStorage.getItem(KEY)===legacy)localStorage.removeItem(KEY);
 return next;
}
async function merge(incoming){
 const records=incoming.map(v=>copy(validate(v)));
 if(!records.length)return reload();
 await transact('readwrite',store=>records.forEach(v=>store.put(v)));
 notify();
 return versions;
}
function latest(){const m=new Map();for(const v of versions){const old=m.get(v.requestId);if(!old||String(v.savedAtText)>String(old.savedAtText)||(v.savedAtText===old.savedAtText&&v.revision>old.revision))m.set(v.requestId,v);}return [...m.values()].sort((a,b)=>String(b.record.date).localeCompare(String(a.record.date))||b.savedAtText.localeCompare(a.savedAtText));}
function forLot(lot,customer=''){return latest().filter(v=>(!customer||norm(v.record.customer)===norm(customer))&&v.record.lots.some(l=>norm(l)===norm(lot)));}
async function init(seed=[]){await reload();if(localStorage.getItem("qa-fa-seed-disabled-v1")==="true")return latest();const added=seed.filter(s=>!versions.some(v=>v.id===s.id));if(added.length)await merge(added);return latest();}
async function clear(){
 await transact('readwrite',store=>store.clear());
 localStorage.removeItem(KEY);
 localStorage.setItem('qa-fa-seed-disabled-v1','true');
 localStorage.setItem('qa-fa-autoload-disabled-v1','true');
 notify();
}
root.FAStore={clear,KEY,CHANGE_KEY,init,reload,merge,latest,forLot,all:()=>copy(versions),validate};
if(typeof module!=='undefined')module.exports=root.FAStore;
})(typeof globalThis!=='undefined'?globalThis:this);
