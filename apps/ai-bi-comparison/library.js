const $=id=>document.getElementById(id),C=QACatalog,esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let cloud,records=[];
const L=window.AIBILibrary;
const label=L.label;
const workspace=window.AIBIWorkspace;
const sides={Before:'base',After:'rev'};
function chosen(side){
 const selection=workspace.selection();
 return side==='Before'?(selection.base?[selection.base]:[]):selection.revisions;
}
const chosenId=side=>chosen(side)[0]?.savedRecord?.id;
async function readRecord(record){return (await api()).loadDocument(record);}
async function api(){return cloud||(cloud=await import('../../shared/qa-cloud.js?v=20261217-bump'));}
function status(s){$('dbStatus').textContent=s;}
const attachmentSaves=new WeakMap(),attachmentLines=new WeakMap(),attachmentRecords=new WeakMap(),savedRecords=new Map();
function saveAttachments(files){
 const result=$('attachmentSaveStatus');
 for(const file of files){
  const line=attachmentLines.get(file)||document.createElement('div');
  attachmentLines.set(file,line);
  line.textContent=file.name+' · Firestore 저장 중…';
  let pending=attachmentSaves.get(file);
  if(!pending){
   pending=(async()=>{
    const book=await window.AIBIWorkspace.readAttachment(file);
    if(workspace.selection().revisions.includes(file)&&!window.AIBIComparison.documentInfo(book).ai.some(item=>item.value))return null;
    const record=await (await api()).saveDocument({file:file.name},book);
    attachmentRecords.set(file,record);
    savedRecords.set(record.id,record);
    records=sortRecords([...records.filter(r=>r.id!==record.id),record]);
    renderList();
    return record;
   })();
   attachmentSaves.set(file,pending);
   pending.catch(()=>attachmentSaves.delete(file));
  }
  pending.then(record=>{
   if(!record){line.textContent=file.name+' · 비교 후 Approve로 새 Revision 등록';return;}
   line.textContent=file.name+' · Firestore 저장 완료 · '+record.kind+' '+record.number+' (Rev '+record.revision+')';
  },error=>{
   line.textContent=file.name+' · 저장 실패 · '+error.message+' · 첨부 문서 다시 저장을 눌러 재시도할 수 있습니다.';
  });
 }
 result.replaceChildren(...window.AIBIWorkspace.attachments().map(file=>attachmentLines.get(file)).filter(Boolean));
}
const approve=$('approve');
approve.onclick=async()=>{
 const candidate=workspace.approval();
 if(!candidate||approve.disabled)return;
 approve.disabled=true;
 const message=$('approvalStatus');
 try{
  const {approveWorkbook}=await import('./approval.js?v=20261231');
  const {book,identity,revision}=approveWorkbook(candidate.original,candidate.revised,candidate.options);
  const save=async()=>{
   if(workspace.approval()!==candidate)throw Error('비교 대상이 바뀌었습니다. 다시 비교하세요.');
   const service=await api();
   const same=(await service.rows('aibiDocuments')).filter(row=>row.kind===identity.kind&&C.norm(row.number)===C.norm(identity.number));
   if(same.some(row=>C.compareRev(row.revision,identity.revision)>0))throw Error('DB에 더 최신 Revision이 있습니다. 최신본을 원본으로 다시 선택하세요.');
   return service.saveDocument({file:identity.number+' ('+revision+').xlsx',approvedFrom:candidate.file.name,approvedBaseRevision:identity.revision},book);
  };
  message.textContent='승인본 저장 중…';
  const record=await (navigator.locks?navigator.locks.request('aibi-approve:'+identity.kind+':'+identity.number,save):save());
  savedRecords.set(record.id,record);
  records=sortRecords([...records.filter(r=>r.id!==record.id),record]);
  renderList();
  message.textContent='승인 완료 · '+record.number+' Rev '+record.revision;
  if(workspace.approval()===candidate)approve.hidden=true;
 }catch(error){message.textContent='승인 실패 · '+error.message;}
 finally{approve.disabled=false;}
};
let autoOriginal;
let initialRefresh;
async function selectOriginalByDevice(files){
 const {base,baseVersion,revisions}=workspace.selection();
 if((base&&base!==autoOriginal)||files[0]!==revisions[0])return;
 const current=()=>{
  const selection=workspace.selection();
  return selection.baseVersion===baseVersion&&selection.revisions[0]===files[0];
 };
 try{
  if(!await initialRefresh||!current())return;
  const books=await Promise.all(files.map(workspace.readAttachment));
  const service=await api();
  const digests=new Set(await Promise.all(books.map(book=>service.hash(C.pack(book)))));
  if(!current())return;
  const orderedDevices=books.flatMap(book=>C.identify(book).devices);
  const match=L.latestForDevices(records.filter(record=>!digests.has(record.digest)),orderedDevices,C.compareRev);
  if(!match){
   if(base===autoOriginal&&base){workspace.clearBase();autoOriginal=null;}
   status(orderedDevices.length?'Device No와 일치하는 비교 원본이 DB에 없습니다.':'개정 파일에서 Device No를 찾지 못했습니다.');
   return;
  }
  for(const field of ['customer','nickname','document'])$(field+'Before').value='';
  $('deviceBefore').value=match.device;
  searchSide('Before');
  activeGroup.Before=L.groupKey(match.record);
  selectRecord('Before',match.record);
  autoOriginal=workspace.selection().base;
  initialSearchAligned=true;
  status(match.device+' · 비교 원본 Rev '+match.record.revision+' 자동 선택');
 }catch(error){if(current())status('Device No 자동 조회 실패 · '+error.message);}
}
window.addEventListener('aibi-files-ready',event=>{
 const files=event.detail;
 if(workspace.selection().revisions[0]===files[0]){
  void selectOriginalByDevice(files).finally(()=>saveAttachments(files));
 }else saveAttachments(files);
});
$('prepareSave').onclick=()=>{
 const files=window.AIBIWorkspace.attachments();
 if(files.length)saveAttachments(files);
 else status('저장할 Excel 파일을 먼저 첨부하세요.');
};
const groupsBySide={Before:[],After:[]},activeGroup={Before:'',After:''},searched={Before:false,After:false},submitted={Before:{},After:{}};
function filters(side){return Object.fromEntries(['customer','device','nickname','document'].map(f=>[f,$(f+side).value.trim()]));}
function renderSide(side){

 if(!searched[side]){$('documents'+side).textContent='검색 조건을 입력한 뒤 검색을 누르세요.';$('revisions'+side).replaceChildren();return;}
 const groups=L.groups(records,submitted[side]);groupsBySide[side]=groups;
 $('documents'+side).innerHTML=groups.length?'<table><thead><tr><th>AI/BI No</th><th>Nickname</th></tr></thead><tbody>'+groups.map((g,i)=>{const newest=[...g.items].sort((a,b)=>C.compareRev(b.revision,a.revision)||String(b.updatedAtText).localeCompare(String(a.updatedAtText)))[0];return `<tr data-group="${i}" class="${g.key===activeGroup[side]?'selected':''}"><td><button type="button" class="document-link" data-group="${i}">${esc([newest.kind,newest.number].filter(Boolean).join(' '))}</button></td><td>${esc(newest.nickname||'—')}</td></tr>`;}).join('')+'</tbody></table>':'검색 결과가 없습니다.';
 if(activeGroup[side]&&!groups.some(g=>g.key===activeGroup[side])){activeGroup[side]='';}
 renderRevisions(side);
}
function renderRevisions(side){const g=groupsBySide[side].find(g=>g.key===activeGroup[side]);if(!g){$('revisions'+side).textContent='문서를 누르면 Revision 목록이 표시됩니다.';return;}
 const items=[...g.items].sort((a,b)=>C.compareRev(b.revision,a.revision)||String(b.updatedAtText).localeCompare(String(a.updatedAtText)));
 $('revisions'+side).innerHTML='<h3>Revision 선택</h3><table><thead><tr><th>Revision</th><th>저장일 / 파일</th></tr></thead><tbody>'+items.map(r=>`<tr data-revision="${esc(r.id)}" class="${r.id===chosenId(side)?'selected':''}"><td><button type="button" class="document-link" data-revision="${esc(r.id)}" aria-pressed="${r.id===chosenId(side)}">Rev ${esc(r.revision)}</button></td><td>${esc(String(r.updatedAtText||'').slice(0,10))}<small>${esc(r.file||'')}</small></td></tr>`).join('')+'</tbody></table>';
}
function renderList(){renderSide('Before');renderSide('After');$('libraryList').textContent=records.length+'개 DB 문서';}
function selectRecord(side,record){
 if(!record)return;
 workspace.use(sides[side],record,()=>readRecord(record));
}
function sortRecords(items){return items.sort((a,b)=>a.number.localeCompare(b.number)||C.compareRev(a.revision,b.revision)||String(a.updatedAtText).localeCompare(String(b.updatedAtText)));}
async function refresh(){try{
 const service=await api(),loaded=sortRecords(await service.rows('aibiDocuments'));
 let failed=0;for(let i=0;i<loaded.length;i++)if((loaded[i].metadataVersion||0)<2){status(`기존 문서 Nickname / Device 갱신 중 (${i+1}/${loaded.length})`);try{loaded[i]=await service.refreshDocumentMetadata(loaded[i],await service.loadDocument(loaded[i]));}catch(e){failed++;console.warn('AI/BI metadata update failed',loaded[i].number,e.message);}}
 records=sortRecords([...new Map([...loaded.map(r=>[r.id,r]),...savedRecords]).values()]);
 renderList();status(`Firestore DB ${records.length}개 문서를 불러왔습니다.`+(failed?` ${failed}개 문서의 Nickname / Device 갱신 실패 · 새로고침으로 재시도하세요.`:''));return true;
 }catch(e){status('Firestore DB 연결 실패: '+e.message);return false;}}
function initCustomerPicker(side){
 const input=$('customer'+side),box=$('customerOptions'+side);let options=[],active=-1;
 function close(){box.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');}
 function mark(){[...box.querySelectorAll('[role="option"]')].forEach((b,i)=>{b.setAttribute('aria-selected',String(i===active));if(i===active){input.setAttribute('aria-activedescendant',b.id);b.scrollIntoView({block:'nearest'});}});}
 function show(all){const q=all?'':input.value.trim().toUpperCase();options=['',...[...new Set(records.map(r=>String(r.customer||'').trim()).filter(Boolean))].sort()].filter(c=>!q||c.toUpperCase().startsWith(q));active=-1;box.innerHTML=options.map((c,i)=>`<button type="button" role="option" id="customer-${side}-${i}" aria-selected="false" data-customer-index="${i}">${esc(c||'전체 고객')}</button>`).join('')||'<span class="customer-empty">일치하는 고객 없음</span>';box.hidden=false;input.setAttribute('aria-expanded','true');input.removeAttribute('aria-activedescendant');}
 function choose(i){input.value=options[i]||'';close();}
 input.addEventListener('focus',()=>show(true));input.addEventListener('click',()=>show(true));input.addEventListener('input',()=>show(false));
 input.addEventListener('keydown',e=>{if(e.key==='Escape'){close();e.stopImmediatePropagation();return;}if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();if(box.hidden)show(true);if(options.length){active=(active+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;mark();}return;}if(e.key==='Enter'&&!box.hidden&&active>=0){e.preventDefault();e.stopImmediatePropagation();choose(active);}if(e.key==='Tab')close();});
 box.addEventListener('mousedown',e=>e.preventDefault());box.addEventListener('click',e=>{const b=e.target.closest('[data-customer-index]');if(b){e.preventDefault();choose(Number(b.dataset.customerIndex));}});
 document.addEventListener('click',e=>{if(!input.parentElement.contains(e.target))close();});
}
for(const side of ['Before','After'])initCustomerPicker(side);
let initialSearchAligned=false;
function searchSide(side){searched[side]=true;submitted[side]=filters(side);activeGroup[side]='';renderSide(side);}
$('refreshDB').onclick=()=>{initialRefresh=refresh();};
for(const side of ['Before','After']){
 $('search'+side).onclick=()=>{searchSide(side);if(side==='Before'&&(!initialSearchAligned||$('alignSearch').checked)){for(const field of ['customer','device','nickname','document'])$(field+'After').value=$(field+'Before').value;searchSide('After');initialSearchAligned=true;$('alignSearch').checked=false;}};
 for(const field of ['customer','device','nickname','document'])$(field+side).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('search'+side).click();}});
 $('documents'+side).onclick=e=>{const button=e.target.closest('[data-group]');if(!button)return;activeGroup[side]=groupsBySide[side][Number(button.dataset.group)].key;renderSide(side);};
 $('revisions'+side).onclick=e=>{const button=e.target.closest('[data-revision]');if(!button)return;selectRecord(side,records.find(record=>record.id===button.dataset.revision));};
 $('clear'+side).onclick=()=>{for(const field of ['customer','device','nickname','document'])$(field+side).value='';searched[side]=false;activeGroup[side]='';renderSide(side);};
}
const recentKey='aibi-view-history-v1';let recentViews=[];
try{const stored=JSON.parse(localStorage.getItem(recentKey)||'[]');if(Array.isArray(stored))recentViews=stored.filter((r,i,a)=>r&&typeof r.id==='string'&&a.findIndex(x=>x?.id===r.id)===i).slice(0,7);}catch{}
try{localStorage.setItem(recentKey,JSON.stringify(recentViews));}catch{}
function recentLabel(r){const text=String(r.number||'').trim().replace(/^(AI|BI)\s+/i,'');const parts=text.replace(/\([^)]*\)\s*$/,'').split('-');return [String(parts[0]||r.customer||'—').slice(0,3).toUpperCase(),String(parts[1]||'—').slice(0,5).toUpperCase(),'('+String(r.revision||text.match(/\(([^)]+)\)\s*$/)?.[1]||'—').replace(/[()]/g,'')+')'];}
function documentUrl(parameters){
 return 'document-view.html?'+new URLSearchParams({...parameters,template:$('processTemplate').value.trim()});
}
function renderRecent(){
 $('recentDocuments').innerHTML=recentViews.map((record,index)=>
  `<a class="recent-document" href="${esc(documentUrl({id:record.id}))}" target="_blank" rel="noopener" data-recent="${index}" title="${esc(label(record))}" aria-label="${esc(label(record))}">${recentLabel(record).map(t=>`<span>${esc(t)}</span>`).join('')}</a>`
 ).join('')||'<span class="recent-empty">조회 이력 없음</span>';
}
function remember(record){
 if(!record)return;
 const {id,number,kind,nickname,revision,customer}=record;
 recentViews=[{id,number,kind,nickname,revision,customer},...recentViews.filter(x=>x.id!==id)].slice(0,7);
 try{localStorage.setItem(recentKey,JSON.stringify(recentViews));}catch{}
 renderRecent();
}
$('recentDocuments').addEventListener('click',event=>{
 const link=event.target.closest('[data-recent]');
 if(!link)return;
 const record=recentViews[Number(link.dataset.recent)];
 if(record){
  link.href=documentUrl({id:record.id});
  // Keep the clicked anchor attached until its default navigation completes.
  setTimeout(()=>remember(record),0);
 }
});
const documentSessions=new Map();
window.AIBISelectedDocumentPage=(token,caller)=>{
 const session=documentSessions.get(token);
 if(!session||session.page!==caller)return null;
 const {file,title}=session;
 return {
  title,async read(){
   const book=await workspace.readAttachment(file);
   remember(file.savedRecord||attachmentRecords.get(file));
   return book;
  }
 };
};
function openDocument(document){
 const token=crypto.randomUUID();
 const page=window.open(documentUrl({selection:token}),'aibi_selected_document_'+token);
 if(!page)return false;
 documentSessions.set(token,{...document,page});
 return true;
}
const blockedDocuments=$('blockedDocuments');
$('viewDocuments').onclick=()=>{
 const documents=['Before','After'].flatMap(side=>chosen(side).map(file=>({
  file,title:(side==='Before'?'원본':'개정')+' · '+file.name
 })));
 for(const [token,session] of documentSessions)if(session.page.closed)documentSessions.delete(token);
 blockedDocuments.replaceChildren();
 for(const entry of documents){
  if(openDocument(entry))continue;
  const button=document.createElement('button');
  button.type='button';
  button.className='secondary';
  button.textContent=entry.title+' 열기';
  button.onclick=()=>{
   if(openDocument(entry))button.remove();
   else status('문서 탭을 열 수 없습니다. 브라우저에서 이 사이트의 팝업을 허용해 주세요.');
  };
  blockedDocuments.append(button);
 }
 if(blockedDocuments.childElementCount)status('브라우저가 일부 탭을 차단했습니다. 문서별 열기 버튼을 눌러 주세요.');
};
function selectionChanged(){
 blockedDocuments.replaceChildren();
 $('viewDocuments').disabled=!chosen('Before').length&&!chosen('After').length;
 for(const side of ['Before','After'])if(searched[side])renderRevisions(side);
 $('attachmentSaveStatus').replaceChildren(...workspace.attachments().map(file=>attachmentLines.get(file)).filter(Boolean));
}
window.addEventListener('aibi-selection-changed',selectionChanged);
renderRecent();
selectionChanged();
function linkNumber(v){return C.norm(String(v||'').replace(/^(AI|BI)\s+/i,'').replace(/\s+/g,''));}
function linkedDocuments(value){return String(value).replace(/©/g,'(C)').replace(/®/g,'(R)').replace(/（/g,'(').replace(/）/g,')').split(/[,;\r\n]+/).map(v=>v.trim()).filter(Boolean);}
async function openRelDocument(ai){
 const info=C.revisionInfo(ai),kind=ai.match(/^(AI|BI)\s+/i)?.[1]?.toUpperCase();
 const found=records.filter(r=>linkNumber(r.number)===linkNumber(info.number)&&(!kind||r.kind===kind)&&(!info.revision||C.norm(r.revision)===C.norm(info.revision)));
 if(!found.length){status('REL에 지정된 AI/BI가 DB에 없습니다: '+ai);return;}
 found.sort((a,b)=>C.compareRev(b.revision,a.revision)||String(b.updatedAtText).localeCompare(String(a.updatedAtText)));
 const r=found[0],p=C.previous(records,r);
 for(const [side,record] of [['Before',p],['After',r]]){
  for(const field of ['customer','device','nickname','document'])$(field+side).value='';
  $('document'+side).value=r.number;submitted[side]=filters(side);searched[side]=true;activeGroup[side]='';renderSide(side);if(record){activeGroup[side]=L.groupKey(record);selectRecord(side,record);renderSide(side);}
 }
 initialSearchAligned=true;
 if(p){const result=await workspace.compare();if(result?.compared)$('results').scrollIntoView({behavior:'smooth',block:'start'});}else status('연결 문서 Rev '+r.revision+' 선택 완료. 이전 Revision이 DB에 없어 자동 비교할 수 없습니다. 원본 문서 조회로 확인하세요.');
}
initialRefresh=refresh();
(async()=>{
 if(!await initialRefresh)return;const ai=new URLSearchParams(location.search).get('ai');if(!ai)return;
 const choices=[...new Set(linkedDocuments(ai))];
 if(choices.length>1){const label=document.createElement('label');label.textContent='REL 연결 AI/BI ';const select=document.createElement('select');for(const value of choices){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option);}label.append(select);$('dbStatus').before(label);select.onchange=async()=>{select.disabled=true;try{await openRelDocument(select.value);}catch(e){status(e.message);}finally{select.disabled=false;}};}
 await openRelDocument(choices[0]);
})().catch(e=>status(e.message));
