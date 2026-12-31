import {connection,hash} from './qa-cloud.js';
import {doc,collection,getDoc,getDocs,setDoc,runTransaction} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js';

export async function publish(kind,key,value,missingOnly=false){
 const db=await connection(), ref=doc(db,kind,await hash(key));
 const data=JSON.stringify(value),digest=await hash(data), existing=await getDoc(ref);
 if(existing.exists()&&(missingOnly||existing.data().digest===digest))return;
 const parts=Math.ceil(data.length/80000);
 for(let i=0;i<parts;i++){
  await setDoc(doc(ref,'parts',digest+'-'+i),{text:data.slice(i*80000,(i+1)*80000)});
 }
 await runTransaction(db,async tx=>{
  const current=await tx.get(ref);
  if(!missingOnly||!current.exists())tx.set(ref,{key,digest,parts});
 });
}
const payloadCache=new Map();let cachedBytes=0;
async function parallel(items,limit,task){
 const result=new Array(items.length);let next=0;
 await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(next<items.length){const i=next++;result[i]=await task(items[i],i);}}));
 return result;
}
export async function history(kind,keyPrefix='',onProgress=()=>{},onError){
 const db=await connection(), snapshot=await getDocs(collection(db,kind));
 const heads=snapshot.docs.filter(head=>!keyPrefix||String(head.data().key||'').startsWith(keyPrefix));
 const total=heads.reduce((n,h)=>n+h.data().parts,0);let completed=0;onProgress(0);
 const records=await parallel(heads,4,async head=>{
  try {
  const {digest,parts}=head.data(),key=kind+':'+head.id+':'+digest;
  if(payloadCache.has(key)){completed+=parts;onProgress(total?completed/total:1);return JSON.parse(payloadCache.get(key));}
  const slices=await parallel(Array.from({length:parts},(_,i)=>i),6,async i=>{
   const part=await getDoc(doc(head.ref,'parts',digest+'-'+i));completed++;onProgress(total?completed/total:1);return part.data().text;
  });
  const text=slices.join('');if(await hash(text)!==digest)throw Error('보고서 무결성 확인 실패');
  if(text.length<=10000000){while(cachedBytes+text.length>10000000&&payloadCache.size){const oldest=payloadCache.keys().next().value;cachedBytes-=payloadCache.get(oldest).length;payloadCache.delete(oldest);}payloadCache.set(key,text);cachedBytes+=text.length;}
   return JSON.parse(text);
  }catch(error){
   if(!onError)throw error;
   onError(head.data().key,error);
   return null;
  }
 });onProgress(1);return records.filter(record=>record!==null);
}
