import {numberedStrips,localNumberedStrips} from './fa-strip-links.js?v=20261228';
import * as cloud from './qa-cloud.js?v=43';
export async function hash(value){if(typeof value==='string')return cloud.hash(value);return [...new Uint8Array(await crypto.subtle.digest('SHA-256',value))].map(v=>v.toString(16).padStart(2,'0')).join('');}
let opening;
async function db(){return opening||(opening=new Promise((resolve,reject)=>{const r=indexedDB.open('QAFAOriginals',1);r.onupgradeneeded=()=>r.result.createObjectStore('files');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}).catch(e=>{opening=null;throw e;}));}
export async function putOriginal(key,value){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('files','readwrite');t.objectStore('files').put(value,key);t.oncomplete=resolve;t.onerror=()=>reject(t.error);});}
export async function getOriginal(record){const d=await db(),value=await new Promise((resolve,reject)=>{const r=d.transaction('files').objectStore('files').get(record.sourceHash);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});if(value)return value;if(record.originalAsset){const r=await fetch(new URL('../apps/fa-history/'+record.originalAsset,import.meta.url));if(!r.ok)throw Error('FA 원본 파일 조회 실패');return toBase64(await r.arrayBuffer());}throw Error('원본 파일이 이 PC에 없습니다. Firestore 새로고침 또는 재첨부하세요.');}
export function toBase64(buffer){let out='';const a=new Uint8Array(buffer);for(let i=0;i<a.length;i+=32768)out+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(out);}
export function fromBase64(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
export async function load(report=()=>{},force=false){if(!force&&localStorage.getItem("qa-fa-autoload-disabled-v1")==="true"){await FAStore.reload();return {count:0,failed:0};}const metas=await cloud.rows('faRequestVersions'),incoming=[];let failed=0;for(let i=0;i<metas.length;i++){report(`FA Firestore 조회 (${i+1}/${metas.length})`);try{const p=await cloud.loadFA(metas[i]);FAStore.validate(p.version);if(p.originalBase64)await putOriginal(p.version.record.sourceHash,p.originalBase64);incoming.push(p.version);}catch(e){failed++;}}await FAStore.merge(incoming);return {count:incoming.length,failed};}
export async function clearLocal(){const d=await db();await new Promise((resolve,reject)=>{const t=d.transaction('files','readwrite');t.objectStore('files').clear();t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('원본 삭제 중단'));});await FAStore.clear();}
export async function clearCloud(report){localStorage.setItem('qa-fa-seed-disabled-v1','true');localStorage.setItem('qa-fa-autoload-disabled-v1','true');return cloud.deleteFAVersions(report);}
export async function save(version){return cloud.saveFA(version,await getOriginal(version.record));}
export async function saveAll(report=()=>{}){const list=FAStore.all();let failed=0;for(let i=0;i<list.length;i++){report(`FA Firestore 저장 (${i+1}/${list.length})`);try{await save(list[i]);}catch(e){failed++;}}return {count:list.length-failed,failed};}


export async function loadStripPositions(lots){
 const wanted=lots.map(lot=>String(lot).trim().toUpperCase().replace(/\s+/g,''));
 const positions=localNumberedStrips(wanted);
 if(wanted.every(lot=>positions.has(lot)))return positions;
 const histories=(await cloud.rows('mappingHistories',true))
  .sort((a,b)=>String(b.createdAtText||'').localeCompare(String(a.createdAtText||'')));
 for(const history of histories){
  const indexed=Array.isArray(history.numberedLots);
  const candidates=indexed?history.numberedLots:String(history.searchMeta||'').toUpperCase().split(/\s+/);
  const unresolved=wanted.filter(lot=>!positions.has(lot)&&candidates.includes(lot));
  if(!unresolved.length)continue;
  const chunks=await cloud.chunks('mappingHistories',history.id,'rowChunks',true);
  if(history.rowChunkCount!=null&&chunks.length!==history.rowChunkCount)continue;
  const found=numberedStrips(chunks.flatMap(chunk=>chunk.rows||[]));
  for(const lot of unresolved)if(found.has(lot))positions.set(lot,found.get(lot));
  if(wanted.every(lot=>positions.has(lot)))break;
 }
 return positions;
}
