import {issueKey,latestIssues} from './issue-core.js?v=85';
import {mtkYieldFirebaseConfig,mappingFirebaseConfig} from './firebase-config.js';
import {initializeApp,getApps} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js';
import {getAuth,signInAnonymously} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-auth.js';
import {getFirestore,collection,getDocs,getDoc,doc,setDoc,writeBatch,serverTimestamp} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js';
let connections={};
export async function connection(mapping=false){const key=mapping?'qa-catalog-mapping':'qa-catalog';if(!connections[key])connections[key]=(async()=>{const app=getApps().find(a=>a.name===key)||initializeApp(mapping?mappingFirebaseConfig:mtkYieldFirebaseConfig,key),auth=getAuth(app);if(!mapping&&!auth.currentUser)await signInAnonymously(auth);return getFirestore(app);})().catch(e=>{delete connections[key];throw e;});return connections[key];}
export async function rows(name,mapping=false){const db=await connection(mapping),s=await getDocs(collection(db,name));return s.docs.map(d=>({id:d.id,...d.data()}));}
export async function chunks(parent,id,name,mapping=false){const db=await connection(mapping),s=await getDocs(collection(db,parent,id,name));return s.docs.map(d=>({id:d.id,...d.data()}));}
export async function hash(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');}
export async function saveDocument(meta,book){
 const identity=QACatalog.identify(book);
 if(!identity.number||!identity.revision||identity.ambiguous)throw Error('문서 내부 AI/BI No와 영문 Revision을 하나로 확인할 수 없습니다.');
 if(!identity.devices.length)throw Error('문서 내부 Device 값을 찾지 못했습니다.');
 const db=await connection(),payload=QACatalog.pack(book),digest=await hash(payload);
 const identityKey=[QACatalog.norm(identity.number),QACatalog.norm(identity.revision),digest];
 let id=await hash(JSON.stringify([identity.kind,...identityKey]));
 if(identity.kindSource==='BUMP Package'){
  const current=await getDoc(doc(db,'aibiDocuments',id));
  if(!current.exists()){
   const previousId=await hash(JSON.stringify(['AI',...identityKey]));
   const previous=await getDoc(doc(db,'aibiDocuments',previousId));
   if(previous.exists()&&previous.data().digest===digest)id=previousId;
  }
 }
 const parts=Array.from({length:Math.ceil(payload.length/90000)},(_,i)=>payload.slice(i*90000,(i+1)*90000));
 for(let i=0;i<parts.length;i+=300){
  const batch=writeBatch(db);
  parts.slice(i,i+300).forEach((data,j)=>batch.set(doc(db,'aibiDocuments',id,'chunks',String(i+j).padStart(5,'0')),{index:i+j,data}));
  await batch.commit();
 }
 const record={...meta,...identity,id,digest,chunkCount:parts.length,rowCount:Object.values(book).reduce((n,a)=>n+a.length,0),updatedAtText:new Date().toISOString()};
 await setDoc(doc(db,'aibiDocuments',id),{...record,uploadedAt:serverTimestamp()});
 return record;
}
export async function loadDocument(record){const a=(await chunks('aibiDocuments',record.id,'chunks')).sort((a,b)=>a.index-b.index);if(a.length!==record.chunkCount||a.some((x,i)=>x.index!==i))throw Error('문서 일부가 없습니다. 다시 저장하세요.');const data=a.map(x=>x.data).join('');if(await hash(data)!==record.digest)throw Error('문서 데이터 검증 실패');return QACatalog.unpack(data);}
export async function saveIssues(items){const db=await connection(),incoming=latestIssues(items),existing=await getDocs(collection(db,'qaIssueSummary'));for(const item of incoming){const key=issueKey(item),id=await hash(key);await setDoc(doc(db,'qaIssueSummary',id),{...item,id:key,updatedAtText:item.updatedAtText||new Date().toISOString(),uploadedAt:serverTimestamp()});const obsolete=existing.docs.filter(d=>d.id!==id&&issueKey(d.data())===key);for(let i=0;i<obsolete.length;i+=350){const batch=writeBatch(db);for(const d of obsolete.slice(i,i+350))batch.delete(d.ref);await batch.commit();}}}

export async function saveTracker(version){const db=await connection(),data=JSON.stringify(version.payload),digest=await hash(data),id=await hash(JSON.stringify([version.series,digest]));if(id!==version.id||digest!==version.digest)throw Error('Tracker Revision 식별자 오류');const existing=await getDoc(doc(db,'dailyTrackerVersions',id));if(existing.exists())return {id,...existing.data()};const parts=Array.from({length:Math.ceil(data.length/90000)},(_,i)=>data.slice(i*90000,(i+1)*90000));for(let i=0;i<parts.length;i+=300){const b=writeBatch(db);parts.slice(i,i+300).forEach((part,j)=>b.set(doc(db,'dailyTrackerVersions',id,'chunks',String(i+j).padStart(5,'0')),{index:i+j,data:part}));await b.commit();}const meta={id,series:version.series,digest,file:version.file,note:version.note||'',savedAtText:version.savedAtText,chunkCount:parts.length,recordCount:version.payload.records.length};await setDoc(doc(db,'dailyTrackerVersions',id),{...meta,uploadedAt:serverTimestamp()});return meta;}
export async function loadTracker(meta){const parts=(await chunks('dailyTrackerVersions',meta.id,'chunks')).sort((a,b)=>a.index-b.index);if(parts.length!==meta.chunkCount||parts.some((x,i)=>x.index!==i))throw Error('Tracker Revision 일부가 없습니다.');const data=parts.map(p=>p.data).join('');if(await hash(data)!==meta.digest)throw Error('Tracker Revision 검증 실패');const payload=JSON.parse(data);if(![1,2].includes(payload.schema)||!Array.isArray(payload.records)||!Array.isArray(payload.sheets))throw Error('Tracker 데이터 형식 오류');return payload;}

export async function refreshDocumentMetadata(record,book){
 const identity=QACatalog.identify(book);
 const packageCorrection=record.kind==='AI'&&identity.kind==='BI'&&identity.kindSource==='BUMP Package';
 if(identity.ambiguous||!identity.number||!identity.devices.length||(identity.kind!==record.kind&&!packageCorrection)||QACatalog.norm(identity.number)!==QACatalog.norm(record.number)||QACatalog.norm(identity.revision)!==QACatalog.norm(record.revision))throw Error('기존 문서와 내부 식별정보가 일치하지 않습니다: '+record.number);
 const patch={nickname:identity.nickname,devices:identity.devices,device:identity.device,customer:identity.customer,kind:identity.kind,package:identity.package,kindSource:identity.kindSource,metadataVersion:identity.metadataVersion};
 await setDoc(doc(await connection(),'aibiDocuments',record.id),patch,{merge:true});
 return {...record,...patch};
}

export async function saveFA(version,originalBase64=''){
 FAStore.validate(version);const record=version.record;
 if(await hash(JSON.stringify(record))!==version.contentDigest||await hash(JSON.stringify([version.requestId,version.contentDigest,version.savedAtText]))!==version.id)throw Error('FA Revision 검증 실패');
 const payload=JSON.stringify({version,originalBase64}),digest=await hash(payload),db=await connection(),ref=doc(db,'faRequestVersions',version.id),existing=await getDoc(ref);
 if(existing.exists()){if(existing.data().digest!==digest)throw Error('FA 동일 ID 데이터 충돌');return {id:version.id,...existing.data()};}
 const parts=Array.from({length:Math.ceil(payload.length/90000)},(_,i)=>payload.slice(i*90000,(i+1)*90000));
 for(let i=0;i<parts.length;i+=300){const b=writeBatch(db);parts.slice(i,i+300).forEach((data,j)=>b.set(doc(db,'faRequestVersions',version.id,'chunks',String(i+j).padStart(5,'0')),{index:i+j,data}));await b.commit();}
 const meta={id:version.id,requestId:version.requestId,revision:version.revision,contentDigest:version.contentDigest,digest,chunkCount:parts.length,customer:record.customer,devices:record.devices,lots:record.lots,date:record.date,status:record.status,savedAtText:version.savedAtText,file:record.sourceFile};
 await setDoc(ref,{...meta,uploadedAt:serverTimestamp()});return meta;
}
export async function loadFA(meta){const parts=(await chunks('faRequestVersions',meta.id,'chunks')).sort((a,b)=>a.index-b.index);if(parts.length!==meta.chunkCount||parts.some((p,i)=>p.index!==i))throw Error('FA 원본 일부가 없습니다.');const data=parts.map(p=>p.data).join('');if(await hash(data)!==meta.digest)throw Error('FA 원본 검증 실패');return JSON.parse(data);}
export async function deleteTrackerVersions(report=()=>{}){const db=await connection(),parents=await rows('dailyTrackerVersions');let count=0;
 for(const parent of parents){const child=await chunks('dailyTrackerVersions',parent.id,'chunks');for(let i=0;i<child.length;i+=300){const b=writeBatch(db);child.slice(i,i+300).forEach(c=>b.delete(doc(db,'dailyTrackerVersions',parent.id,'chunks',c.id)));await b.commit();}const b=writeBatch(db);b.delete(doc(db,'dailyTrackerVersions',parent.id));await b.commit();report(++count,parents.length);}return count;}

export async function deleteFAVersions(report=()=>{}){const db=await connection(),parents=await rows('faRequestVersions');let count=0;
 for(const parent of parents){const child=await chunks('faRequestVersions',parent.id,'chunks');for(let i=0;i<child.length;i+=300){const b=writeBatch(db);child.slice(i,i+300).forEach(c=>b.delete(doc(db,'faRequestVersions',parent.id,'chunks',c.id)));await b.commit();}const b=writeBatch(db);b.delete(doc(db,'faRequestVersions',parent.id));await b.commit();report(++count,parents.length);}return count;}

export async function saveNPI(sheets){const db=await connection(),data=JSON.stringify(sheets),digest=await hash(data),parts=Array.from({length:Math.ceil(data.length/90000)},(_,i)=>data.slice(i*90000,(i+1)*90000));for(let i=0;i<parts.length;i+=300){const batch=writeBatch(db);parts.slice(i,i+300).forEach((data,j)=>batch.set(doc(db,'npiVersions',digest,'chunks',String(i+j).padStart(5,'0')),{index:i+j,data}));await batch.commit();}await setDoc(doc(db,'npiVersions',digest),{digest,chunkCount:parts.length,savedAtText:new Date().toISOString()});return digest;}
export async function loadNPI(){const metas=(await rows('npiVersions')).sort((a,b)=>b.savedAtText.localeCompare(a.savedAtText));if(!metas.length)return [];const m=metas[0],parts=(await chunks('npiVersions',m.id,'chunks')).sort((a,b)=>a.index-b.index);if(parts.length!==m.chunkCount)throw Error('NPI 원본 일부 누락');const data=parts.map(p=>p.data).join('');if(await hash(data)!==m.digest)throw Error('NPI 데이터 검증 실패');const result=JSON.parse(data);if(!Array.isArray(result))throw Error('NPI 형식 오류');return result;}
export async function deleteNPI({keep='',versions}={}){const db=await connection();for(const p of versions??await rows('npiVersions')){if(p.id===keep)continue;const cs=await chunks('npiVersions',p.id,'chunks');for(let i=0;i<cs.length;i+=300){const b=writeBatch(db);cs.slice(i,i+300).forEach(c=>b.delete(doc(db,'npiVersions',p.id,'chunks',c.id)));await b.commit();}const b=writeBatch(db);b.delete(doc(db,'npiVersions',p.id));await b.commit();}}

export async function savePO(records){const db=await connection();for(const r of records){const ref=doc(db,'mntPORecords',await hash(r.id));const old=await getDoc(ref);if(old.exists()&&String(old.data().receivedAt||old.data().date||'')>String(r.receivedAt||r.date||''))continue;await setDoc(ref,r);}}
