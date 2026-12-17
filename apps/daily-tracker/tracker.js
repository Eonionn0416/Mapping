import {latestBy,lotIndex,trackerLots} from '../../shared/qa-lot-links.js?v=20261217-lot-list';
import '../npi-status/reliability-status.js?v=20261217';

const $=id=>document.getElementById(id),C=TrackerCore,esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let db,versions=[],pending,cloud,busy=true;const params=new URLSearchParams(location.search);let linkedCustomer=params.get('qaCustomer');
const displayStamp=s=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'}).format(new Date(s));
async function api(){return cloud||(cloud=await import('../../shared/qa-cloud.js?v=85'));}
async function hash(s){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',typeof s==='string'?new TextEncoder().encode(s):s))].map(v=>v.toString(16).padStart(2,'0')).join('');}
async function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('QADailyTracker',1);r.onupgradeneeded=()=>r.result.createObjectStore('versions',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function readLocal(){return new Promise((resolve,reject)=>{const r=db.transaction('versions').objectStore('versions').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function persist(v){return new Promise((resolve,reject)=>{const t=db.transaction('versions','readwrite');t.objectStore('versions').put(v);t.oncomplete=resolve;t.onerror=()=>reject(t.error);});}
function table(rows){return '<div class="table-wrap"><table><thead><tr><th>No</th><th>Criteria</th><th>Device No</th><th>Lot</th><th>Current status / 진행 내용</th><th>Owner</th><th>Start</th><th>Due</th><th>Progress</th></tr></thead><tbody>'+rows.map(r=>`<tr><td>${esc(r.no)}</td><td>${esc(r.criteria)}</td><td class="identifiers">${esc((r.devices||[]).join('\n'))}</td><td class="identifiers">${esc((r.lots||[]).join('\n'))}</td><td class="body">${esc(r.body)}</td><td>${esc(r.owner)}</td><td>${esc(r.startDate)}</td><td>${esc(r.dueDate)}</td><td>${esc(r.hidden?'Done · 숨김 시트':r.progress||r.state)}</td></tr>`).join('')+'</tbody></table></div>';}
let faMatches=()=>[],relMatches=()=>[],remoteFA=[];
function indexFA(){
 const local=FAStore.latest().map(version=>({...version,customer:version.record.customer,lots:version.record.lots}));
 faMatches=lotIndex(latestBy([...local,...remoteFA],'requestId'));
}
async function loadLotLinks(){
 const [local,fa,rel]=await Promise.allSettled([
  FAStore.reload(),api().then(cloud=>cloud.rows('faRequestVersions')),api().then(cloud=>cloud.rows('relScheduleRaw'))
 ]);
 if(fa.status==='fulfilled')remoteFA=fa.value;
 if(local.status==='fulfilled'||fa.status==='fulfilled')indexFA();
 if(rel.status==='fulfilled'){
  const plans=NPIReliability.index(rel.value.map(row=>({...row,customer:row.customer||String(row.sourceFileName||'').match(/\bSAN(?:DISK)?\b/i)?.[0]?.replace(/SANDISK/i,'SAN')})));
  relMatches=lotIndex(plans.map(plan=>({...plan,lots:[...plan.lots]})));
 }
 render();
}
function relationBadges(items,customer){
 const lots=items.flatMap(trackerLots);
 const fa=faMatches(lots,customer).map(entry=>{
  const href='../fa-history/?'+new URLSearchParams({qaFA:entry.id});
  return `<a class="lot-relation" href="${esc(href)}" title="${esc(entry.lots.join(', '))}">FA</a>`;
 }).join('');
 const rel=relMatches(lots,customer);
 return fa+(rel.length?`<span class="lot-relation" title="${esc(rel.map(entry=>entry.relNo).join(' · '))}">Rel</span>`:'');
}
function groupHTML(g,items){return `<section class="title-group"><h2><span class="badge ${DailyDueOrder.badge(items)}">${esc(g.customer||'미기재')}</span>${esc(g.title)}</h2><p>${esc(g.sheet)} · ${items.length}개 항목${relationBadges(items,g.customer)}</p>${table(items)}</section>`;}
const chosen=()=>versions.find(v=>v.id===$('revision').value);
const customerTab=value=>C.cust(value)==='AUSTIN'?'BDR':C.cust(value);
function render(){QACustomerTabs.sync('customer');const v=chosen();if(!v?.payload){for(const id of ['metrics','revisionInfo','done','other','changes'])$(id).textContent='';$('doneCount').textContent='Done 이력';$('otherCount').textContent='기타 / 상태 미기재';$('ongoing').innerHTML='<div class="panel empty">조회할 Revision이 없습니다.</div>';return;}const prevCustomer=customerTab($('customer').value),records=v.payload.records.map(r=>({...r,customer:customerTab(r.customer)})),customers=[...new Set(['MTK','MNT','BDR',...records.map(r=>r.customer).filter(Boolean)])].sort();$('customer').innerHTML='<option value="">All customers</option>'+customers.map(c=>`<option>${esc(c)}</option>`).join('');$('customer').value=customers.includes(customerTab(linkedCustomer))?customerTab(linkedCustomer):prevCustomer;linkedCustomer=null;QACustomerTabs.sync('customer');const groups=DailyDueOrder.groups(C.groups(records.filter(r=>!$('customer').value||r.customer===$('customer').value),{search:$('search').value})),active=DailyDueOrder.active(groups),done=groups.filter(g=>g.done.length),other=groups.filter(g=>g.other.length),n=k=>groups.reduce((n,g)=>n+g[k].length,0);$('metrics').innerHTML=[['On going',n('ongoing')],['Done 이력',n('done')],['기타 상태',n('other')],['Title',groups.length]].map(([k,v])=>`<div>${esc(k)}<strong>${v}</strong></div>`).join('');$('revisionInfo').textContent=`${v.file} · ${displayStamp(v.savedAtText)} KST · ${v.note||''} · 참조 시트는 진행 이슈에서 제외합니다.`;$('ongoing').innerHTML=active.map(g=>groupHTML(g,g.ongoing)+(g.done.length?`<details class="panel"><summary>${esc(g.title)} · Done 이력 ${g.done.length}개</summary>${table(g.done)}</details>`:'')).join('')||'<div class="panel empty">이 조건의 On going 항목이 없습니다.</div>';$('doneCount').textContent=`Done 이력 ${n('done')}개 · 숨김 시트 포함`;$('done').innerHTML=done.map(g=>groupHTML(g,g.done)).join('');$('otherCount').textContent=`기타 / 상태 미기재 ${n('other')}개`;$('other').innerHTML=other.map(g=>groupHTML(g,g.other)).join('');const prev=versions.filter(x=>x.series===v.series&&x.savedAtText<v.savedAtText&&x.payload).sort((a,b)=>b.savedAtText.localeCompare(a.savedAtText))[0];$('changes').innerHTML=prev?C.changes(prev.payload,v.payload).map(c=>`<p><b>${esc(c.type)}</b> · ${esc(c.record.customer)} · ${esc(c.record.title)} · ${esc(c.record.no)}<br>${esc(c.before?.body||'')} ${c.before?'→':''} ${esc(c.record.body)}<br>${esc(c.before?.state||'')} ${c.before?'→':''} ${esc(c.record.state)}</p>`).join('')||'<p>직전 Revision과 진행 항목이 같습니다.</p>':'<p>직전 Revision을 선택해 불러온 뒤 이 Revision을 다시 선택하면 비교할 수 있습니다.</p>';}
function revisionList(select){const previous=select||$('revision').value;versions.sort((a,b)=>b.savedAtText.localeCompare(a.savedAtText)||a.id.localeCompare(b.id));$('revision').innerHTML=versions.map((v,i)=>`<option value="${v.id}">${esc(v.series)} · ${esc(displayStamp(v.savedAtText))} · ${esc(v.note||v.file)} · ${v.id.slice(0,6)}</option>`).join('');$('revision').value=versions.some(v=>v.id===previous)?previous:versions[0]?.id||'';}
async function selectRevision(){let v=chosen();if(!v)return;try{if(!v.payload){$('status').textContent='저장된 Revision을 불러옵니다.';const payload=await (await api()).loadTracker(v);v={...v,payload,cloudSaved:true};versions=versions.map(x=>x.id===v.id?v:x);await persist(v);}const prior=versions.filter(x=>x.series===v.series&&x.savedAtText<v.savedAtText).sort((a,b)=>b.savedAtText.localeCompare(a.savedAtText))[0];if(prior&&!prior.payload){try{const loaded={...prior,payload:await (await api()).loadTracker(prior)};versions=versions.map(x=>x.id===prior.id?loaded:x);await persist(loaded);}catch{}}render();}catch(e){$('status').textContent='Revision 조회 실패: '+e.message;}}
async function refreshCloud(){const remote=await (await api()).rows('dailyTrackerVersions'),map=new Map(versions.map(v=>[v.id,v]));for(const r of remote)map.set(r.id,{...map.get(r.id),...r,cloudSaved:true});versions=[...map.values()];revisionList();await selectRevision();}
let fileReadSequence=0;
async function readSelectedFile(file){try{return await file.arrayBuffer();}catch(first){return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error||first);reader.readAsArrayBuffer(file);});}}
$('file').onchange=async e=>{const sequence=++fileReadSequence;pending=null;$('save').disabled=true;$('preview').textContent='';try{const f=e.target.files[0];if(!f)return;$('status').textContent='Excel을 읽는 중…';const bytes=await readSelectedFile(f);if(sequence!==fileReadSequence)return;const w=XLSX.read(bytes,{type:'array'}),payload={...C.parse(w,XLSX),sourceDigest:await hash(bytes)};pending={file:f.name,payload};const g=C.groups(payload.records);$('preview').textContent=`${payload.records.length}개 항목 / ${g.length}개 Title · 숨김 시트 ${payload.sheets.filter(s=>s.hidden&&s.kind!=='reference').length}개는 Done으로 처리합니다.`;$('save').disabled=false;$('status').textContent='Excel을 읽었습니다. 새 Revision 저장을 누르면 이력으로 남습니다.';}catch(error){if(sequence!==fileReadSequence)return;pending=null;$('save').disabled=true;$('status').textContent=['NotReadableError','NotAllowedError','SecurityError'].includes(error.name)?'파일에 접근할 수 없습니다. Excel에서 저장한 뒤 파일을 다시 선택하세요. OneDrive 파일이면 다운로드를 완료하거나 로컬 폴더에 복사한 파일을 선택하세요. 기존 Revision은 유지됩니다.':error.message;}finally{if(sequence===fileReadSequence)e.target.value='';}};
$('save').onclick=async()=>{if(busy||!pending)return;busy=true;$('save').disabled=true;try{const series=$('series').value.trim();if(!series)throw Error('Report series를 입력하세요.');const digest=await hash(JSON.stringify(pending.payload)),id=await hash(JSON.stringify([series,digest]));let v=versions.find(x=>x.id===id);if(!v){v={id,series,digest,file:pending.file,note:$('revisionNote').value.trim(),savedAtText:new Date().toISOString(),payload:pending.payload,cloudSaved:false};await persist(v);versions.push(v);}revisionList(id);render();$('status').textContent='브라우저에 Revision을 저장했습니다. Firestore에 저장 중…';try{const meta=await (await api()).saveTracker(v);Object.assign(v,meta,{cloudSaved:true});await persist(v);$('status').textContent='Revision을 브라우저와 Firestore에 저장했습니다.';}catch(e){$('status').textContent='브라우저 저장 완료. Firestore 저장 대기: '+e.message;}pending=null;$('preview').textContent='';}catch(e){$('status').textContent=e.message;$('save').disabled=false;}finally{busy=false;}};
$('sync').onclick=async()=>{if(busy)return;busy=true;try{for(const v of versions.filter(v=>v.payload&&!v.cloudSaved)){const meta=await (await api()).saveTracker(v);Object.assign(v,meta,{cloudSaved:true});await persist(v);}await refreshCloud();$('status').textContent='Firestore Revision 이력을 동기화했습니다.';}catch(e){$('status').textContent='동기화 실패: '+e.message;}finally{busy=false;}};$('revision').onchange=selectRevision;$('customer').onchange=render;$('search').oninput=render;
(async()=>{try{db=await openDB();versions=await readLocal();if(!versions.length&&localStorage.getItem('daily-tracker-seed-disabled-v1')!=='true'&&globalThis.DailyTrackerInitial){await persist(globalThis.DailyTrackerInitial);versions=[globalThis.DailyTrackerInitial];}if(params.get('qaTitle'))$('search').value=params.get('qaTitle');revisionList(params.get('qaVersion'));render();$('status').textContent='저장 이력을 불러왔습니다. 새 Excel로 Revision을 추가할 수 있습니다.';try{if(localStorage.getItem('daily-tracker-cloud-autoload-disabled-v1')!=='true')await refreshCloud();if(params.get('qaVersion')){revisionList(params.get('qaVersion'));await selectRevision();}}catch(e){$('status').textContent='브라우저 이력으로 표시합니다. Firestore 연결: '+e.message;}}catch(e){$('status').textContent='저장소 오류: '+e.message;}finally{busy=false;}})();

async function clearTracker(where){
 if(busy){$('status').textContent='진행 중인 저장 / 조회가 끝나면 다시 시도하세요.';return;}
 if(!confirm(where==='local'?'이 PC의 Daily Tracker 전체 Revision을 삭제할까요? Firestore 이력은 유지됩니다.':'Firestore의 Daily Tracker 전체 Revision과 원본 조각을 삭제할까요? 이 PC의 Local 이력은 유지됩니다.'))return;
 busy=true;$('clearLocal').disabled=$('clearCloud').disabled=true;
 try{
  localStorage.setItem('daily-tracker-seed-disabled-v1','true');localStorage.setItem('daily-tracker-cloud-autoload-disabled-v1','true');
  if(where==='local'){
   await new Promise((resolve,reject)=>{const t=db.transaction('versions','readwrite');t.objectStore('versions').clear();t.oncomplete=resolve;t.onerror=()=>reject(t.error);});
   versions=[];pending=null;$('save').disabled=true;$('file').value='';$('preview').textContent='';revisionList();render();$('status').textContent='Local 전체 Revision 삭제 완료. 기본 파일과 Firestore 이력 자동 불러오기를 중지했습니다. 새 Excel을 첨부하거나 동기화 버튼으로 다시 불러올 수 있습니다.';
  }else{
   const count=await (await api()).deleteTrackerVersions((n,total)=>$('status').textContent=`Firestore 삭제 중 ${n}/${total}`);
   versions=versions.filter(v=>v.payload);for(const v of versions){v.cloudSaved=false;await persist(v);}revisionList();render();
   $('status').textContent=`Firestore ${count}개 Revision 및 원본 조각 삭제 완료. Local 이력은 유지됩니다. 동기화하면 Local 이력이 다시 업로드됩니다.`;
  }
 }catch(e){$('status').textContent='삭제 실패: '+e.message+' · 일부 처리가 완료되었을 수 있습니다. 같은 버튼으로 다시 시도하세요.';}finally{busy=false;$('clearLocal').disabled=$('clearCloud').disabled=false;}
}
$('clearLocal').onclick=()=>clearTracker('local');$('clearCloud').onclick=()=>clearTracker('cloud');

async function previewTrackerBytes(bytes,name){pending=null;$('save').disabled=true;const w=XLSX.read(bytes,{type:'array'}),payload={...C.parse(w,XLSX),sourceDigest:await hash(bytes)};pending={file:name,payload};$('preview').textContent=payload.records.length+'개 항목 / '+C.groups(payload.records).length+'개 Title';$('save').disabled=false;$('status').textContent='파일 읽기 완료. 새 Revision 저장을 누르세요.';}
$('pickFile').onclick=async()=>{if(busy)return;try{if(!window.showOpenFilePicker){$('file').click();return;}const [handle]=await window.showOpenFilePicker({multiple:false,types:[{description:'Excel',accept:{'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['.xlsx','.xlsm']}}]});const file=await handle.getFile();let bytes;try{bytes=await file.arrayBuffer();}catch{bytes=await (await handle.getFile()).arrayBuffer();}await previewTrackerBytes(bytes,file.name);}catch(e){if(e.name!=='AbortError')$('status').textContent='직접 선택 실패: '+e.message+' · 첨부 Daily Tracker 불러오기를 사용할 수 있습니다.';}};
$('providedFile').onclick=async()=>{if(busy)return;busy=true;try{const response=await fetch('provided-daily-20261023.xlsx');if(!response.ok)throw Error('첨부 파일 불러오기 실패');await previewTrackerBytes(await response.arrayBuffer(),'Daily Tracker.xlsx');}catch(e){$('status').textContent=e.message;}finally{busy=false;}};

async function importDailyFromFolder(file){
 if(busy||pending)throw Error('현재 첨부 또는 저장을 마친 뒤 다시 확인하세요.');busy=true;
 try{const bytes=await readSelectedFile(file),payload={...C.parse(XLSX.read(bytes,{type:'array'}),XLSX),sourceDigest:await hash(bytes)},series=$('series').value.trim()||'Daily Tracker',digest=await hash(JSON.stringify(payload)),id=await hash(JSON.stringify([series,digest]));
  const old=versions.find(v=>v.id===id),version=old?{...old,payload}:{id,series,digest,file:file.name,note:'폴더 자동 가져오기',savedAtText:new Date().toISOString(),payload,cloudSaved:false};
  $('status').textContent='Daily Firestore 저장 중…';const meta=await (await api()).saveTracker(version);Object.assign(version,meta,{cloudSaved:true});versions=versions.filter(v=>v.id!==id);versions.push(version);
  let warning='';try{await persist(version);}catch(e){warning=' · Local 캐시 저장 실패: '+e.message;}
  revisionList(id);render();$('status').textContent='Daily Firestore 저장 완료 · '+file.name+warning;
 }catch(e){$('status').textContent='Daily 자동 가져오기 / Firestore 저장 실패: '+e.message;throw e;}finally{busy=false;}
}
QAAutoMail.start('daily',()=>!!db&&!busy&&!pending,importDailyFromFolder,{label:'Daily 폴더 자동 가져오기 · Firestore',forceOnClick:true});

if(window.parent===window){
 void loadLotLinks();
 window.addEventListener('storage',event=>{
  if(event.key===FAStore.CHANGE_KEY)FAStore.reload().then(()=>{indexFA();render();}).catch(console.warn);
 });
}

if(window.parent===window){
 let date=DailyDueOrder.day();
 setInterval(()=>{
  const current=DailyDueOrder.day();
  if(current!==date){date=current;render();}
 },60000);
}

