import * as S from '../../shared/fa-service.js?v=20261231-fa-toolbar';
import {exportRequest,exportTemplate} from './fa-workbook.js?v=20261231-table-layout';
import {mountReports} from './fa-report-panel.js?v=20261231-table-layout';
import {checkPdf,clearReports,readReport,reportFile,reportsForRequest,reportRequest,saveReport} from './fa-report.js?v=20261231-table-layout';
import {matchingRequests,mergeFARecords} from './fa-merge.js?v=20261231-table-layout';
import {localNumberedStrips,stripStoragePrefix,matchUnitStrips} from '../../shared/fa-strip-links.js?v=20261228-mtk';
import {lotIndex,ongoingDaily} from '../../shared/qa-lot-links.js?v=20261231-san';
const $=id=>document.getElementById(id),C=FACore,esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reportPanel=mountReports($('faReports'));
const latestRequests=()=>{
 const all=FAStore.latest(),merged=new Set(all.flatMap(v=>v.record.mergedRequestIds||[]));
 return all.filter(v=>!merged.has(v.requestId));
};
let current=null,requestId='',dirty=false,busy=false,activeStrip='';
let stripPositions=new Map(),stripLookup=Promise.resolve();
let stripLookupRevision=0;
let dailyMatches=()=>[],dailyState='불러오는 중…';
async function loadDaily(){
 try{
  dailyMatches=lotIndex(await ongoingDaily(await import('../../shared/qa-cloud.js?v=85')));
  dailyState='—';
 }catch{dailyState='Daily 조회 실패';}
 renderList();
}
function dailyCell(record){
 const items=dailyMatches(record.lots,record.customer);
 return items.length?items.map(entry=>{
  const query=new URLSearchParams({qaTitle:entry.title,qaVersion:entry.versionId,qaCustomer:entry.customer});
  const meta=[entry.criteria,entry.owner,entry.dueDate&&'Due '+entry.dueDate].filter(Boolean).join(' · ');
  return '<div class="fa-daily-item"><a href="../daily-tracker/?'+esc(query)+'">'+esc(entry.title)+'</a>'+
   '<div>'+esc(entry.body)+'</div><small>'+esc(meta)+'</small></div>';
 }).join(''):dailyState;
}
const labels={department:'요청 부서',requester:'요청 담당자',sampleDate:'Sample 전달 일자',background:'Failure history / Background',relCondition:'Rel condition',failureOrigin:'Failure origin',failMode:'Fail mode',pinInformation:'Fail pin information',pcbVendor:'PCB Vendor',shipping:'Shipping state',failRate:'Fail rate',processIssue:'Process issue',remark:'Remark / Due'};
function status(s){$('status').textContent=s;}
function download(bytes,file,type='application/octet-stream'){const u=URL.createObjectURL(new Blob([bytes],{type})),a=document.createElement('a');a.href=u;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
async function guard(fn){
 if(busy)return;
 const controls=['save','files','attachFiles','new','clearFAAll'].map($);
 busy=true;controls.forEach(control=>{control.disabled=true;});
 try{await fn();}
 catch(e){status(e.message);$('saveStatus').textContent=e.message;}
 finally{busy=false;controls.forEach(control=>{control.disabled=false;});}
}
function canLeave(){return !dirty||confirm('저장하지 않은 FA 수정이 있습니다. 변경을 버리고 이동할까요?');}
function renderList(){const selected=$('uploadTarget').value;$('uploadTarget').innerHTML='<option value="">자동 · PDF에서 새 요청서 만들기</option>'+latestRequests().map(v=>`<option value="${esc(v.requestId)}">${esc(v.record.date)} · ${esc(v.record.lots.join(', '))} · ${esc(v.record.mode)} · ${esc(v.record.sampleQtyText)} · Rev ${v.revision}</option>`).join('');$('uploadTarget').value=selected;const q=$('search').value,c=C.norm($('filterCustomer').value),state=$('filterStatus').value,rows=latestRequests().filter(v=>C.matches(v.record,q)&&(!c||C.norm(v.record.customer)===c)&&(!state||v.record.status===state));$('list').innerHTML='<table><thead><tr><th>요청일 / 상태</th><th>Customer / Device</th><th>FA 대상 Lot</th><th>분석 / Sample</th><th>원본 / Revision</th><th>Daily Tracker · On going</th><th>FA 결과</th></tr></thead><tbody>'+rows.map(v=>`<tr><td>${esc(v.record.date||(v.record.reportDate?v.record.reportDate+' (보고일)':''))}<br>${esc(v.record.status)}</td><td>${esc(v.record.customer)}<br>${esc(v.record.devices.join(', '))}</td><td>${esc(v.record.lots.join(', '))}</td><td>${esc(v.record.mode)} · ${esc(v.record.sampleQtyText)}<br>${v.record.units.length} Units</td><td>${esc(v.record.sourceFile)}<br>Rev ${v.revision} · ${esc(v.savedAtText.slice(0,10))}</td><td>${dailyCell(v.record)}</td><td><button data-open="${esc(v.id)}">요청서 / 결과 열기</button></td></tr>`).join('')+'</tbody></table>';}
function open(v){if(requestId!==v.requestId)activeStrip='';current=C.clone(v.record);requestId=v.requestId;dirty=false;$('editor').hidden=false;$('editorTitle').textContent='FA · '+(current.lots.join(', ')||current.sourceFile);for(const [id,value]of Object.entries({customer:current.customer,devices:current.devices.join(', '),lots:current.lots.join(', '),date:current.date,mode:current.mode||'NDFA',state:current.status,quantity:current.sampleQtyText}))$(id).value=value;
 $('requestOverview').innerHTML='<table class="request-table"><tbody>'+[['Customer',current.customer,'요청일',current.date],['Device',current.devices.join(', '),'분석',current.mode],['LOT ID',current.lots.join(', '),'Sample',current.sampleQtyText]].map(row=>'<tr>'+row.map((v,i)=>`<${i%2?'td':'th'}>${esc(v)}</${i%2?'td':'th'}>`).join('')+'</tr>').join('')+'</tbody></table>';$('mainFields').innerHTML='<details><summary>요청 상세 정보</summary><table class="request-table"><tbody>'+Object.entries(labels).filter(([k])=>current.fields[k]).map(([k,label])=>`<tr><th>${label}</th><td>${esc(current.fields[k])}</td></tr>`).join('')+'</tbody></table></details>';$('warnings').innerHTML=current.warnings.map(w=>'<p class="warning">'+esc(w)+'</p>').join('');$('source').textContent=JSON.stringify({file:current.originalFile||current.sourceFile,sourceSheet:current.sourceSheet,sourceCells:current.sourceCells},null,2);
 $('versions').innerHTML=FAStore.all().filter(x=>x.requestId===requestId).sort((a,b)=>b.savedAtText.localeCompare(a.savedAtText)).map(x=>`<option value="${esc(x.id)}">Rev ${x.revision} · ${esc(x.savedAtText)} · ${esc(x.id.slice(0,6))}</option>`).join('');$('versions').value=v.id;
 $('original').textContent=current.pdfOrigin?'첨부 원본 PDF 다운로드':'첨부 원본 다운로드';
 $('saveStatus').textContent=current.pdfOrigin?'PDF에서 생성한 이력입니다. 기본 양식을 내려받아 Fail Pin을 입력할 수 있습니다.':'수정 Excel을 첨부하면 이 요청서의 새 Revision으로 저장합니다.';reportPanel.openRequest(requestId,current?.mergedRequestIds);renderSummary();refreshStripPositions();renderStrips();}
function capture(){if(!current)return;current.customer=$('customer').value.trim();current.devices=$('devices').value.split(/[,;\r\n]+/).map(C.text).filter(Boolean);current.lots=$('lots').value.split(/[,;\r\n]+/).map(C.norm).filter(Boolean);current.date=$('date').value;current.mode=$('mode').value;current.status=$('state').value;current.sampleQtyText=$('quantity').value;for(const e of document.querySelectorAll('[data-field]'))current.fields[e.dataset.field]=e.value;}
function renderSummary(){
 const bins=C.bins(current),columns=['device','lot','flow','des','retest','input','good','fail','yield'];
 const headers=['Device','LOT ID','FLOW','Des','ReTest','InQty','Good','Fail','Yield',...bins.flatMap(bin=>[bin,bin==='B1'?'Bin1 rate':bin+' rate'])];
 const percent=value=>value===''||value==null?'':(Number(value)*100).toFixed(2)+'%';
 const rows=current.summaries.map(C.summaryValues).map(row=>{
  const values=columns.map(key=>key==='yield'?percent(row.yield):row[key]);
  for(const bin of bins){
   const amount=row.bins?.[bin];
   const rate=row.reported?row.binRates?.[bin]:row.input>0&&amount!==''&&amount!=null?amount/row.input:null;
   values.push(amount,percent(rate));
  }
  return '<tr>'+values.map(value=>'<td>'+esc(value)+'</td>').join('')+'</tr>';
 });
 $('summary').innerHTML='<table class="lot-summary"><thead><tr>'+headers.map(header=>'<th>'+esc(header)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
}
function refreshStripPositions(){
 const record=current, revision=++stripLookupRevision;
 stripPositions=localNumberedStrips(record.lots);
 $('stripLinkStatus').textContent='2DID 좌표 확인 중…';
 renderUnits();
 stripLookup=S.loadStripPositions(record.lots).then(positions=>{
  if(current!==record||revision!==stripLookupRevision)return;
  stripPositions=positions;
  const linked=matchUnitStrips(record.units,positions).filter(Boolean).length;
  $('stripLinkStatus').textContent=linked?'2DID 좌표 '+linked+'/'+record.units.length+' Unit 연결':'2DID 좌표가 없습니다. Mapping에서 No가 있는 Excel을 첨부하세요.';
  renderUnits();
 }).catch(()=>{
  if(current===record&&revision===stripLookupRevision)$('stripLinkStatus').textContent='저장된 2DID 조회 실패 · 이 브라우저에 불러온 좌표를 표시합니다.';
 });
}
window.addEventListener('storage',event=>{
 if(current&&event.key?.startsWith(stripStoragePrefix))refreshStripPositions();
});
function renderUnits(){const requestFields=C.requestColumns(current.sourceCells);current.units=C.orderedUnits(current.units);const results=current.units.map(C.unitResults);const tests=[...new Set([...C.TESTS,...results.flatMap(Object.keys)])].filter(t=>C.key(t)!=='FAILMODE'&&!C.unitDetailHeader(t)&&!requestFields.has(C.key(t))).filter(t=>results.some(row=>String(row[t]??'').trim()!==''));
 const linked=matchUnitStrips(current.units,stripPositions);
 const headers=['Unit','Fail Mode','Lot','Test name','Fail Pin',...C.UNIT_DETAILS.slice(1),'Strip No','X','Y',...tests];
 $('units').innerHTML='<table><thead><tr>'+headers.map(header=>'<th>'+esc(header)+'</th>').join('')+'</tr></thead><tbody>'+current.units.map((u,i)=>{
 const m=linked[i]||u.manualPosition||u.stripPosition;
 const manual=m&&m===u.manualPosition;
 const [testName,...details]=C.UNIT_DETAILS.map(header=>C.unitDetail(u,header));
 const values=[u.failMode||u.results?.['Fail Mode'],u.lot||m?.lot,testName,u.failPin,...details,m?.stripId,m?.x,m?.y,...tests.map(t=>results[i][t])];
 return `<tr><td><b>Unit#${u.number}</b><p>${manual?'수동 Strip 위치':''}</p>${manual?`<a href="#" class="fa-map-link" data-manual-open="${esc(u.id)}" aria-haspopup="dialog">Map</a>`:''}</td>`+values.map(value=>'<td>'+esc(value)+'</td>').join('')+'</tr>';
 }).join('')+'</tbody></table>';
}
async function versionFor(record,id){const contentDigest=await S.hash(JSON.stringify(record)),latest=FAStore.all().filter(v=>v.requestId===id).sort((a,b)=>b.revision-a.revision||b.savedAtText.localeCompare(a.savedAtText))[0],existing=latest?.contentDigest===contentDigest?latest:null;if(existing)return {version:existing,duplicate:true};const savedAtText=new Date().toISOString(),revision=Math.max(0,...FAStore.all().filter(v=>v.requestId===id).map(v=>v.revision))+1;return {version:{id:await S.hash(JSON.stringify([id,contentDigest,savedAtText])),requestId:id,contentDigest,revision,savedAtText,record:C.clone(record)},duplicate:false};}
async function saveCurrent({validateUnitLots=true}={}){capture();if(!current.customer||!current.devices.length||!current.lots.length)throw Error('Customer / Device / FA 대상 Lot을 입력하세요.');if(validateUnitLots&&current.units.some(u=>(C.norm(u.lot)||u.manualPosition)&&![...current.lots,...current.summaries.map(r=>r.lot)].map(C.norm).includes(C.norm(u.lot))))throw Error('지정한 Unit의 Lot은 FA 대상 Lot 중 하나여야 합니다.');for(const r of current.summaries){for(const value of [r.input,r.good,r.fail,...Object.values(r.bins||{})])if(value!==''&&(!Number.isFinite(Number(value))||Number(value)<0))throw Error('Lot Summary 수량 / Bin은 0 이상의 숫자로 입력하세요.');if(r.yield!==''&&(!Number.isFinite(Number(r.yield))||Number(r.yield)<0||Number(r.yield)>1))throw Error('Yield는 0~1 사이 값으로 입력하세요. 예: 0.995');}current.units=C.orderedUnits(current.units);if(!current.sourceHash){current.sourceHash=requestId;current.originalAsset='template.xlsx';}
 const {version,duplicate}=await versionFor(current,requestId);await FAStore.merge([version]);dirty=false;renderList();open(version);if(current.pdfOrigin||current.pdfIntakes?.length){$('saveStatus').textContent='PDF 이력을 이 브라우저에 저장했습니다.';return;}$('saveStatus').textContent=duplicate?'동일한 내용이 이미 저장되어 있습니다.':'Rev '+version.revision+' 브라우저 저장 완료. Firestore 저장 중…';try{await S.save(version);$('saveStatus').textContent='Rev '+version.revision+' 브라우저 / Firestore 저장 완료.';}catch(e){$('saveStatus').textContent='브라우저 저장 완료. Firestore 저장 실패: '+e.message;}}
async function importRequest(file,target){
 const buffer=await file.arrayBuffer(),sourceHash=await S.hash(buffer);
 const workbook=XLSX.read(buffer,{type:'array'});
 const record=C.read(workbook,XLSX,file.name);
 record.sourceHash=sourceHash;
 const latest=latestRequests();
 const candidates=latest.filter(v=>[v.record.sourceFile,v.record.originalFile].includes(file.name)||v.record.sourceFile===record.sourceFile||C.requestFilename(v.record)===C.requestFilename(record));
 const linkedId=workbook.Sheets['FA Unit Link']?.M2?.v;
 const linked=linkedId&&latest.find(v=>v.requestId===linkedId||v.record.mergedRequestIds?.includes(linkedId));
 if(!target&&!linked&&candidates.length>1&&!matchingRequests(candidates,record).length)throw Error('같은 파일명의 이력이 여러 개입니다. 첨부할 이력을 선택하세요.');
 const matched=target?latest.find(v=>v.requestId===target):linked||matchingRequests(candidates,record)[0]||candidates[0];
 if(target&&!matched)throw Error('첨부할 이력을 다시 선택하세요.');
 if(matched){
  const previous=matched.record;
  if(matched!==linked&&!matchingRequests([matched],record).length)
   throw Error('선택한 이력과 Customer / Lot / 분석 구분이 다릅니다. 새 요청서로 첨부하세요.');
  for(const unit of record.units){
   const old=previous.units.find(v=>C.norm(v.sourceUnit)===C.norm(unit.sourceUnit)&&C.norm(v.lot)===C.norm(unit.lot));
   if(old?.manualPosition)unit.manualPosition=C.clone(old.manualPosition);
  }
  if(previous.strips)record.strips=C.clone(previous.strips);
 }
 await S.putOriginal(sourceHash,S.toBase64(buffer));
 return mergeIntake(record,matched,sourceHash);
}
async function mergeIntake(record,preferred,defaultId,beforeCommit,existingPdf){
 const matching=matchingRequests(latestRequests(),record);
 const canonical=preferred||matching.find(v=>!v.requestId.startsWith('pdf-'))||existingPdf||matching[0];
 const other=matching.filter(v=>v.requestId!==canonical?.requestId);
 if(existingPdf&&existingPdf.requestId!==canonical?.requestId&&!other.some(v=>v.requestId===existingPdf.requestId))other.push(existingPdf);
 let merged=canonical?.record;
 for(const version of other)merged=mergeFARecords(merged,version.record);
 if(record.pdfOrigin&&merged?.status)record.status=merged.status;
 merged=mergeFARecords(merged,record);
 merged.mergedRequestIds=[...new Set([...(merged.mergedRequestIds||[]),...other.map(v=>v.requestId)])];
 const {version}=await versionFor(merged,canonical?.requestId||defaultId);
 await beforeCommit?.(version);
 await FAStore.merge([version]);
 return version;
}
async function importPdfRequest(file,target){
 const bytes=await file.arrayBuffer();
 checkPdf(bytes);
 const id=await S.hash(bytes),requestId='pdf-'+id;
 const latest=latestRequests();
 const existing=latest.find(v=>(v.record.pdfIntakes?.includes(id)||v.record.pdfOrigin===id)&&(!target||target===v.requestId));
 if(existing?.record.pdfFieldsV3?.includes(id))return existing;
 const preferred=target?latest.find(v=>v.requestId===target):null;
 if(target&&!preferred)throw Error('첨부할 이력을 다시 선택하세요.');
 let extracted;
 try{extracted=await readReport(bytes);}
 catch(error){console.warn('FA PDF text extraction failed',error);extracted={};}
 const record=reportRequest(extracted,file.name,id);
 record.pdfIntakes=[id];
 if(extracted.background||extracted.summary)record.pdfFieldsV3=[id];
 else if(existing)return existing;
 if(preferred&&record.lots.length&&!matchingRequests([preferred],record).length)throw Error('PDF의 Lot이 선택한 이력과 다릅니다.');
 if(!extracted.background&&!extracted.summary)record.warnings.push('PDF에서 Background와 FA Summary를 읽지 못했습니다. 기본 양식에서 내용을 입력할 수 있습니다.');
 return mergeIntake(record,preferred,requestId,version=>saveReport({
  id,requestId:version.requestId,name:file.name,reportNo:extracted.reportNo||'',date:extracted.date||'',
  background:extracted.background||'',summary:extracted.summary||'',savedAt:new Date().toISOString()
 },new Blob([file],{type:'application/pdf'})),existing);
}
function attach(files){
 if(!files.length)return;
 return guard(async()=>{
  const target=$('uploadTarget').value;
  const excel=files.filter(file=>/\.xlsx?$/i.test(file.name));
  const pdf=files.filter(file=>/\.pdf$/i.test(file.name));
  const errors=files.filter(file=>!excel.includes(file)&&!pdf.includes(file)).map(file=>file.name+' · 지원하지 않는 형식');
  if(!excel.length&&!pdf.length)throw Error(errors.join(' / '));
  if(excel.length>1&&(pdf.length||target))throw Error('PDF 또는 기존 이력과 함께 첨부할 때는 요청서 Excel을 한 개만 선택하세요.');
  const existing=!excel.length&&target&&latestRequests().find(v=>v.requestId===target);
  if(pdf.length&&!excel.length&&target&&!existing)throw Error('첨부할 이력을 다시 선택하세요.');
  if((excel.length||existing?.requestId!==requestId)&&!canLeave())return;
  const imported=[];
  for(const file of excel){
   try{imported.push(await importRequest(file,target));}
   catch(e){errors.push(file.name+' · '+e.message);}
  }
  const generated=[];
  const pdfTarget=imported.at(-1)||existing;
  if(!excel.length||pdfTarget){
   for(const file of pdf){
    status(file.name+' · PDF에서 FA 요청서를 만드는 중…');
    try{generated.push(await importPdfRequest(file,pdfTarget?.requestId));}
    catch(e){errors.push(file.name+' · '+e.message);}
   }
  }
  if(imported.length||generated.length){
   $('uploadTarget').value='';
   renderList();
   open(generated.at(-1)||imported.at(-1));
  }
  if(pdf.length&&excel.length&&!pdfTarget){
   errors.push('요청서 Excel을 등록하지 못해 PDF 연결을 진행하지 않았습니다.');
  }
  if(generated.length)$('faReports').scrollIntoView({behavior:'smooth'});
  for(const version of imported){
   if(version.record.pdfIntakes?.length)continue;
   try{await S.save(version);}
   catch(e){errors.push('Firestore 저장 실패 · '+e.message);}
  }
  const counts=[excel.length&&imported.length+'개 요청서 저장',generated.length&&generated.length+'개 PDF 이력 반영'];
  status([...counts,...errors].filter(Boolean).join(' / '));
 });
}
const drop=$('attachmentDrop'),filePicker=$('files');
$('attachFiles').onclick=()=>filePicker.click();
filePicker.onchange=()=>{
 const files=Array.from(filePicker.files);
 filePicker.value='';
 void attach(files);
};
drop.ondragover=e=>{
 if(!Array.from(e.dataTransfer.types).includes('Files'))return;
 e.preventDefault();
 e.dataTransfer.dropEffect=busy?'none':'copy';
 drop.classList.toggle('dragging',!busy);
};
drop.ondragleave=e=>{if(!drop.contains(e.relatedTarget))drop.classList.remove('dragging');};
drop.ondrop=e=>{
 e.preventDefault();
 drop.classList.remove('dragging');
 void attach(Array.from(e.dataTransfer.files));
};
$('new').onclick=()=>guard(async()=>{if(!canLeave())return;const id=crypto.randomUUID(),record={schema:1,customer:'MNT',devices:[],lots:[],date:new Date().toLocaleDateString('sv-SE'),mode:'NDFA',status:'Requested',sampleQtyText:'',fields:{},summaries:[],units:[],warnings:[],sourceCells:{},sourceFile:'신규 FA 요청서',sourceHash:id,originalAsset:'template.xlsx'};open({requestId:id,id:'',revision:0,record});dirty=true;});
$('save').onclick=()=>guard(saveCurrent);$('list').onclick=e=>{const b=e.target.closest('[data-open]');if(b&&!busy&&canLeave()){open(FAStore.all().find(v=>v.id===b.dataset.open));$('editor').scrollIntoView({behavior:'smooth'});}};
for(const id of ['search','filterCustomer','filterStatus'])$(id).addEventListener(id==='filterStatus'?'change':'input',renderList);
$('editor').addEventListener('input',e=>{if(e.target.closest('#stripPanel,#faReports'))return;dirty=true;if(e.target.dataset.summary!==undefined){const r=current.summaries[Number(e.target.dataset.summary)],value=e.target.value;if(e.target.dataset.bin)r.bins[e.target.dataset.bin]=value===''?'':Number(value);else {const k=e.target.dataset.key;r[k]=['input','good','fail','yield'].includes(k)?value===''?'':Number(value):value;}}if(e.target.dataset.unit!==undefined){const u=current.units[Number(e.target.dataset.unit)];if(e.target.dataset.test){u.results=u.results||{};u.results[e.target.dataset.test]=e.target.value;}else u[e.target.dataset.key]=e.target.value;}});
$('summary').onclick=e=>{const b=e.target.closest('[data-remove-summary]');if(b){current.summaries.splice(Number(b.dataset.removeSummary),1);dirty=true;renderSummary();}};
$('units').onclick=e=>{
 const link=e.target.closest('[data-manual-open]');
 if(!link)return;
 e.preventDefault();
 const position=current.units.find(u=>u.id===link.dataset.manualOpen)?.manualPosition;
 if(position){activeStrip=position.stripId;renderStrips();$('stripPanel').scrollIntoView({behavior:'smooth'});}
};
$('addSummary').onclick=()=>{capture();current.summaries.push({device:current.devices[0]||'',lot:current.lots[0]||'',flow:'',retest:'',input:'',good:'',fail:'',yield:'',bins:Object.fromEntries(C.bins(current).map(b=>[b,''])),extra:{}});dirty=true;renderSummary();};
$('addBin').onclick=()=>{const b=C.binKey($('binName').value);if(!b){$('saveStatus').textContent='B16 / BIN900 / JAM처럼 Bin 번호를 입력하세요.';return;}if(!current.summaries.length)$('addSummary').click();for(const r of current.summaries)if(!(b in r.bins))r.bins[b]='';dirty=true;renderSummary();};
$('addUnit').onclick=()=>{capture();current.units.push({id:crypto.randomUUID(),lot:current.lots[0]||'',failPin:'',results:{}});dirty=true;renderUnits();};
$('versions').onchange=()=>{if(!busy&&canLeave())open(FAStore.all().find(v=>v.id===$('versions').value));};
$('blankTemplate').onclick=()=>guard(exportTemplate);
$('original').onclick=()=>guard(async()=>{
 if(current.pdfOrigin){
  const pdf=await reportFile(current.pdfOrigin);
  if(!pdf)throw Error('저장된 PDF가 없습니다.');
  download(pdf,current.sourceFile,'application/pdf');
 }else download(S.fromBase64(await S.getOriginal(current)),C.requestFilename(current,/\.xls$/i.test(current.originalFile||current.sourceFile)?'xls':'xlsx'));
});
$('download').onclick=()=>guard(async()=>{
 if(!current.pdfOrigin){capture();if(!current.devices.length||!current.lots.length)throw Error('Device / Lot을 입력하세요.');}
 await stripLookup;
 await exportRequest(current,requestId,stripPositions,await reportsForRequest(requestId,current.mergedRequestIds));
});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});

function stripDefinitions(){
 const strips=new Map((current.strips||[]).map(strip=>[strip.id,strip]));
 for(const unit of current.units){
  const p=unit.manualPosition;
  if(p?.rule?.x?.length&&p.rule.y?.length&&!strips.has(p.stripId))strips.set(p.stripId,{id:p.stripId,x:p.rule.x,y:p.rule.y});
 }
 return strips;
}
function nextStripUnit(){
 return C.orderedUnits(current.units).find(u=>!u.manualPosition);
}
function renderStrips(){
 const strips=stripDefinitions();
 if(!strips.has(activeStrip))activeStrip=strips.keys().next().value||'';
 $('stripChoices').innerHTML=[...strips.keys()].map(id=>`<button type="button" data-strip="${esc(id)}" aria-pressed="${id===activeStrip}">${esc(id)}</button>`).join('');
 const strip=strips.get(activeStrip),next=nextStripUnit();
 $('stripStatus').textContent=next?'다음 위치 · Unit#'+next.number:'모든 Unit의 위치가 지정되었습니다.';
 if(!strip){$('stripGrid').innerHTML='';return;}
 const occupied=new Map(current.units.filter(u=>u.manualPosition?.stripId===strip.id).map(u=>[JSON.stringify([String(u.manualPosition.x),String(u.manualPosition.y)]),u.number]));
 $('stripGrid').innerHTML='<table class="fa-strip-grid"><thead><tr><th>Y / X</th>'+strip.x.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+strip.y.map((y,yi)=>'<tr><th>'+esc(y)+'</th>'+strip.x.map((x,xi)=>{
  const number=occupied.get(JSON.stringify([x,y]));
  return `<td><button type="button" data-x="${xi}" data-y="${yi}" aria-label="X ${esc(x)} Y ${esc(y)}"${number||!next?' disabled':''}>${number?'#'+number:'·'}</button></td>`;
 }).join('')+'</tr>').join('')+'</tbody></table>';
}
async function updateStrip(change){
 const before=C.clone(current),prior=activeStrip,wasDirty=dirty;
 try{change();dirty=true;await saveCurrent();renderStrips();}
 catch(error){current=before;activeStrip=prior;dirty=wasDirty;renderUnits();renderStrips();throw error;}
}
$('stripAdd').onclick=()=>guard(async()=>{
 const id=$('stripNumber').value.trim();
 if(!id)throw Error('Strip No를 입력하세요.');
 if(stripDefinitions().has(id))throw Error('이미 등록된 Strip No입니다.');
 const x=C.stripAxis($('stripX').value),y=C.stripAxis($('stripY').value);
 if(x.length*y.length>2500)throw Error('Strip은 최대 2,500칸까지 만들 수 있습니다.');
 await updateStrip(()=>{current.strips=[...(current.strips||[]),{id,x,y}];activeStrip=id;});
 $('stripNumber').value='';$('stripX').value='';$('stripY').value='';
});
$('stripChoices').onclick=e=>{const button=e.target.closest('[data-strip]');if(button&&!busy){activeStrip=button.dataset.strip;renderStrips();}};
$('stripGrid').onclick=e=>{
 const button=e.target.closest('[data-x][data-y]');
 if(!button||button.disabled)return;
 return guard(async()=>{
  const strip=stripDefinitions().get(activeStrip),next=nextStripUnit();
  if(!strip||!next)return;
  const x=strip.x[Number(button.dataset.x)],y=strip.y[Number(button.dataset.y)];
  const unit=current.units.find(u=>u.id===next.id);
  const lot=unit.lot||(current.lots.length===1?current.lots[0]:'');
  if(!lot)throw Error('이 Unit의 Lot을 Excel에서 지정한 뒤 다시 첨부하세요.');
  await updateStrip(()=>{unit.lot=lot;unit.manualPosition={manual:true,unit:unit.id,lot,stripId:strip.id,x,y,rule:{name:strip.id,x:strip.x,y:strip.y}};});
 });
};

try{await FAStore.init(globalThis.FAInitial||[]);renderList();status(latestRequests().length+'개 FA 요청 이력을 불러왔습니다.');const p=new URLSearchParams(location.search),id=p.get('qaFA'),lot=p.get('qaLot');if(lot)$('search').value=lot;renderList();const linked=FAStore.all().find(v=>v.id===id)||latestRequests().find(v=>v.requestId===id);if(linked)open(linked);}catch(e){status('FA 이력 로드 실패: '+e.message);}

$('clearFAAll').onclick=()=>{
 if(busy||!confirm('이 브라우저와 Firestore의 FA 요청서 전체 Revision, 원본 및 이 브라우저에 저장한 FA 결과 PDF를 삭제할까요? 삭제한 데이터는 되돌릴 수 없습니다.'))return;
 void guard(async()=>{
  reportPanel.openRequest(null);
  try{
   await S.clearHistory(clearReports,(n,total)=>status(`FA Firestore 삭제 ${n}/${total}`));
   current=null;requestId='';dirty=false;activeStrip='';
   $('editor').hidden=true;$('files').value='';$('uploadTarget').value='';
   renderList();
   status('Local과 Firestore의 FA 이력 삭제 완료.');
  }catch(e){
   if(requestId)reportPanel.openRequest(requestId,current?.mergedRequestIds);
   status('FA 삭제를 완료하지 못했습니다. 같은 버튼으로 재시도하세요. '+e.message);
  }
 });
};
window.addEventListener('storage',async e=>{if(e.key===FAStore.CHANGE_KEY&&!busy){await FAStore.reload();renderList();if(!FAStore.all().some(v=>v.requestId===requestId)){current=null;dirty=false;$('editor').hidden=true;}}});

guard(async()=>{
 const result=await S.load(status);
 const opened=requestId;
 for(const version of latestRequests().filter(v=>v.record.pdfOrigin&&!v.record.pdfFieldsV3?.includes(v.record.pdfOrigin))){
  try{
   const id=version.record.pdfOrigin;
   const [pdf,reports]=await Promise.all([reportFile(id),reportsForRequest(version.requestId,version.record.mergedRequestIds)]);
   const name=reports.find(report=>report.id===id)?.name||version.record.sourceFile;
   if(pdf)await importPdfRequest(new File([pdf],name,{type:'application/pdf'}));
  }catch(error){console.warn('FA PDF 이관 실패',error);}
 }
 renderList();
 const id=new URLSearchParams(location.search).get('qaFA');
 const initial=id&&FAStore.all().find(v=>v.id===id||v.requestId===id);
 const target=initial?.requestId||opened;
 const linked=target&&latestRequests().find(v=>v.requestId===target||v.record.mergedRequestIds?.includes(target));
 if(linked&&!dirty)open(linked);
 if(result.failed)status('FA Firestore 조회 실패 '+result.failed+'건');
});
void loadDaily();
