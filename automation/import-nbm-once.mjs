// Import a supplied NBM workbook using the same authenticated, chunked report
// format as shared/report-history.js. No service credentials are needed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),XLSX=require('../shared/vendor/xlsx.full.min.js');
const root=path.resolve(import.meta.dirname,'..');
const core=fs.readFileSync(path.join(root,'apps/customer-reports/nbm-core.js'),'utf8');
const {parseNBM}=await import('data:text/javascript;base64,'+Buffer.from(core).toString('base64'));
const input=process.argv[2];if(!input)throw Error('Provide the NBM .xlsx path.');
const bytes=fs.readFileSync(input),name=path.basename(input);
const report={...parseNBM(bytes,name,XLSX),originalBase64:bytes.toString('base64')};
const config=fs.readFileSync(path.join(root,'shared/firebase-config.js'),'utf8').split('export const mtkYieldFirebaseConfig =')[1];
const apiKey=config.match(/apiKey:\s*"([^"]+)"/)[1],project=config.match(/projectId:\s*"([^"]+)"/)[1];
async function json(url,options={}){const response=await fetch(url,options),value=await response.json();if(!response.ok)throw Error('HTTP '+response.status+': '+(value.error?.message||'request failed'));return value;}
const auth=await json('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key='+apiKey,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({returnSecureToken:true})});
const headers={'Content-Type':'application/json',Authorization:'Bearer '+auth.idToken};
const digestOf=text=>crypto.createHash('sha256').update(text).digest('hex');
const key='nbm-'+report.date,id=digestOf(key),data=JSON.stringify(report),digest=digestOf(data),parts=Math.ceil(data.length/80000);
const database=`projects/${project}/databases/(default)`,document=`${database}/documents/qaSanInventory/${id}`,endpoint='https://firestore.googleapis.com/v1/';
const writes=Array.from({length:parts},(_,i)=>({update:{name:document+'/parts/'+digest+'-'+i,fields:{text:{stringValue:data.slice(i*80000,(i+1)*80000)}}}}));
writes.push({update:{name:document,fields:{key:{stringValue:key},digest:{stringValue:digest},parts:{integerValue:String(parts)}}}});
await json(endpoint+database+'/documents:commit',{method:'POST',headers,body:JSON.stringify({writes})});
const saved=await json(endpoint+document,{headers});
if(saved.fields.digest.stringValue!==digest)throw Error('Report digest differs after upload.');
let restored='';for(let i=0;i<parts;i++)restored+=(await json(endpoint+document+'/parts/'+digest+'-'+i,{headers})).fields.text.stringValue;
if(digestOf(restored)!==digest)throw Error('Report readback integrity check failed.');
const checked=JSON.parse(restored);if(digestOf(Buffer.from(checked.originalBase64,'base64'))!==digestOf(bytes))throw Error('Original attachment differs after upload.');
console.log(JSON.stringify({uploaded:true,verified:true,collection:'qaSanInventory',key,parts,lots:report.lots.length,originalBytes:bytes.length}));
