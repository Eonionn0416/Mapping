import * as S from '../../shared/fa-service.js?v=20261228-mtk';
import {exportRequest,exportTemplate} from './fa-workbook.js?v=20261230-report';
import {mountReports} from './fa-report-panel.js?v=20261230';
import {reportList} from './fa-report.js?v=20261230';
import {localNumberedStrips,stripStoragePrefix,matchUnitStrips} from '../../shared/fa-strip-links.js?v=20261228-mtk';
import {lotIndex,ongoingDaily} from '../../shared/qa-lot-links.js?v=20261217-lot-list';
const $=id=>document.getElementById(id),C=FACore,esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const showReports=mountReports($('faReports'),S.hash);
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
async function guard(fn){if(busy)return;busy=true;for(const id of ['save','files','new','sync','refresh','restore'])$(id).disabled=true;try{await fn();}catch(e){status(e.message);$('saveStatus').textContent=e.message;}finally{busy=false;for(const id of ['save','files','new','sync','refresh','restore'])$(id).disabled=false;}}
function canLeave(){return !dirty||confirm('저장하지 않은 FA 수정이 있습니다. 변경을 버리고 이동할까요?');}
function renderList(){const selected=$('uploadTarget').value;$('uploadTarget').innerHTML='<option value="">새 요청서 / 같은 파일명 자동 연결</option>'+FAStore.latest().map(v=>`<option value="${esc(v.requestId)}">${esc(v.record.date)} · ${esc(v.record.lots.join(', '))} · ${esc(v.record.mode)} · ${esc(v.record.sampleQtyText)} · Rev ${v.revision}</option>`).join('');$('uploadTarget').value=selected;const q=$('search').value,c=C.norm($('filterCustomer').value),state=$('filterStatus').value,rows=FAStore.latest().filter(v=>C.matches(v.record,q)&&(!c||C.norm(v.record.customer)===c)&&(!state||v.record.status===state));$('list').innerHTML='<table><thead><tr><th>요청일 / 상태</th><th>Customer / Device</th><th>FA 대상 Lot</th><th>분석 / Sample</th><th>원본 / Revision</th><th>Daily Tracker · On going</th><th>FA 결과</th></tr></thead><tbody>'+rows.map(v=>`<tr><td>${esc(v.record.date)}<br>${esc(v.record.status)}</td><td>${esc(v.record.customer)}<br>${esc(v.record.devices.join(', '))}</td><td>${esc(v.record.lots.join(', '))}</td><td>${esc(v.record.mode)} · ${esc(v.record.sampleQtyText)}<br>${v.record.units.length} Units</td><td>${esc(v.record.sourceFile)}<br>Rev ${v.revision} · ${esc(v.savedAtText.slice(0,10))}</td><td>${dailyCell(v.record)}</td><td><button data-open="${esc(v.id)}">요청서 / 결과 열기</button></td></tr>`).join('')+'</tbody></table>';}
function open(v){if(requestId!==v.requestId)activeStrip='';current=C.clone(v.record);requestId=v.requestId;dirty=false;$('editor').hidden=false;$('editorTitle').textContent='FA · '+current.lots.join(', ');for(const [id,value]of Object.entries({customer:current.customer,devices:current.devices.join(', '),lots:current.lots.join(', '),date:current.date,mode:current.mode||'NDFA',state:current.status,quantity:current.sampleQtyText}))$(id).value=value;
 $('requestOverview').innerHTML='<table class="request-table"><tbody>'+[['Customer',current.customer,'요청일',current.date],['Device',current.devices.join(', '),'분석',current.mode],['LOT ID',current.lots.join(', '),'Sample',current.sampleQtyText]].map(row=>'<tr>'+row.map((v,i)=>`<${i%2?'td':'th'}>${esc(v)}</${i%2?'td':'th'}>`).join('')+'</tr>').join('')+'</tbody></table>';$('mainFields').innerHTML='<details><summary>요청 상세 정보</summary><table class="request-table"><tbody>'+Object.entries(labels).filter(([k])=>current.fields[k]).map(([k,label])=>`<tr><th>${label}</th><td>${esc(current.fields[k])}</td></tr>`).join('')+'</tbody></table></details>';$('warnings').innerHTML=current.warnings.map(w=>'<p class="warning">'+esc(w)+'</p>').join('');$('source').textContent=JSON.stringify({file:current.originalFile||current.sourceFile,sourceSheet:current.sourceSheet,sourceCells:current.sourceCells},null,2);
 $('versions').innerHTML=FAStore.all().filter(x=>x.requestId===requestId).sort((a,b)=>b.savedAtText.localeCompare(a.savedAtText)).map(x=>`<option value="${esc(x.id)}">Rev ${x.revision} · ${esc(x.savedAtText)} · ${esc(x.id.slice(0,6))}</option>`).join('');$('versions').value=v.id;
 $('saveStatus').textContent='수정 Excel을 첨부하면 이 요청서의 새 Revision으로 저장합니다.';showReports(requestId);renderSummary();refreshStripPositions();renderStrips();}
function capture(){if(!current)return;current.customer=$('customer').value.trim();current.devices=$('devices').value.split(/[,;\r\n]+/).map(C.text).filter(Boolean);current.lots=$('lots').value.split(/[,;\r\n]+/).map(C.norm).filter(Boolean);current.date=$('date').value;current.mode=$('mode').value;current.status=$('state').value;current.sampleQtyText=$('quantity').value;for(const e of document.querySelectorAll('[data-field]'))current.fields[e.dataset.field]=e.value;}
function renderSummary(){const bins=C.bins(current),columns=['device','lot','flow','des','retest','input','good','fail','yield'],names=['Device','LOT ID','FLOW','Des','ReTest','InQty','Good','Fail','Yield'];const value=(r,k)=>k==='yield'&&r[k]!==''&&r[k]!=null?Number(r[k]*100).toFixed(2)+'%':r[k]??'';$('summary').innerHTML='<table class="lot-summary"><thead><tr>'+names.concat(bins).map(n=>'<th>'+esc(n)+'</th>').join('')+'</tr></thead><tbody>'+current.summaries.map(C.summaryValues).map(r=>'<tr>'+columns.map(k=>'<td>'+esc(value(r,k))+'</td>').join('')+bins.map(b=>'<td>'+esc(r.bins[b]??'')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';}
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
function renderUnits(){const requestFields=C.requestColumns(current.sourceCells);current.units=C.orderedUnits(current.units);const tests=[...new Set([...C.TESTS,...current.units.flatMap(u=>Object.keys(u.results||{}))])].filter(t=>C.key(t)!=='FAILMODE'&&!requestFields.has(C.key(t))).filter(t=>current.units.some(u=>String(u.results?.[t]??'').trim()!==''));
 const linked=matchUnitStrips(current.units,stripPositions);
 $('units').innerHTML='<table><thead><tr><th>Unit</th><th>Fail Mode</th><th>Lot</th><th>Strip No</th><th>X</th><th>Y</th><th>Fail Pin</th>'+tests.map(t=>'<th>'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+current.units.map((u,i)=>{
 const m=linked[i]||u.manualPosition;
 const manual=m&&m===u.manualPosition;
 return `<tr><td><b>Unit#${u.number}</b><p>${manual?'수동 Strip 위치':''}</p>${manual?`<a href="#" class="fa-map-link" data-manual-open="${esc(u.id)}" aria-haspopup="dialog">Map</a>`:''}</td><td>${esc(u.failMode||u.results?.['Fail Mode']||'')}</td><td>${esc(u.lot||m?.lot||'')}</td>`+[m?.stripId,m?.x,m?.y].map(v=>'<td>'+esc(v??'')+'</td>').join('')+`<td>${esc(u.failPin)}</td>`+tests.map(t=>'<td>'+esc(u.results?.[t]??'')+'</td>').join('')+'</tr>';
 }).join('')+'</tbody></table>';
}
async function versionFor(record,id){const contentDigest=await S.hash(JSON.stringify(record)),latest=FAStore.all().filter(v=>v.requestId===id).sort((a,b)=>b.revision-a.revision||b.savedAtText.localeCompare(a.savedAtText))[0],existing=latest?.contentDigest===contentDigest?latest:null;if(existing)return {version:existing,duplicate:true};const savedAtText=new Date().toISOString(),revision=Math.max(0,...FAStore.all().filter(v=>v.requestId===id).map(v=>v.revision))+1;return {version:{id:await S.hash(JSON.stringify([id,contentDigest,savedAtText])),requestId:id,contentDigest,revision,savedAtText,record:C.clone(record)},duplicate:false};}
async function saveCurrent({validateUnitLots=true}={}){capture();if(!current.customer||!current.devices.length||!current.lots.length)throw Error('Customer / Device / FA 대상 Lot을 입력하세요.');if(validateUnitLots&&current.units.some(u=>(C.norm(u.lot)||u.manualPosition)&&![...current.lots,...current.summaries.map(r=>r.lot)].map(C.norm).includes(C.norm(u.lot))))throw Error('지정한 Unit의 Lot은 FA 대상 Lot 중 하나여야 합니다.');for(const r of current.summaries){for(const value of [r.input,r.good,r.fail,...Object.values(r.bins||{})])if(value!==''&&(!Number.isFinite(Number(value))||Number(value)<0))throw Error('Lot Summary 수량 / Bin은 0 이상의 숫자로 입력하세요.');if(r.yield!==''&&(!Number.isFinite(Number(r.yield))||Number(r.yield)<0||Number(r.yield)>1))throw Error('Yield는 0~1 사이 값으로 입력하세요. 예: 0.995');}current.units=C.orderedUnits(current.units);if(!current.sourceHash){current.sourceHash=requestId;current.originalAsset='template.xlsx';}
 const {version,duplicate}=await versionFor(current,requestId);await FAStore.merge([version]);dirty=false;renderList();open(version);$('saveStatus').textContent=duplicate?'동일한 내용이 이미 저장되어 있습니다.':'Rev '+version.revision+' 브라우저 저장 완료. Firestore 저장 중…';try{await S.save(version);$('saveStatus').textContent='Rev '+version.revision+' 브라우저 / Firestore 저장 완료.';}catch(e){$('saveStatus').textContent='브라우저 저장 완료. Firestore 저장 실패: '+e.message+' · 전체 이력 Firestore 저장으로 재시도하세요.';}}
$('files').onchange=()=>guard(async()=>{if(!canLeave())return;if($('uploadTarget').value&&$('files').files.length>1)throw Error('기존 이력의 Revision에는 파일 한 개씩 첨부하세요.');const results=[],errors=[];for(const file of Array.from($('files').files)){try{const buffer=await file.arrayBuffer(),sourceHash=await S.hash(buffer),record=C.read(XLSX.read(buffer,{type:'array'}),XLSX,file.name);record.sourceHash=sourceHash;await S.putOriginal(sourceHash,S.toBase64(buffer));const target=$('uploadTarget').value,candidates=FAStore.latest().filter(v=>[v.record.sourceFile,v.record.originalFile].includes(file.name)||v.record.sourceFile===record.sourceFile||C.requestFilename(v.record)===C.requestFilename(record));if(!target&&candidates.length>1)throw Error('같은 파일명의 이력이 여러 개입니다. 첨부할 이력을 선택하세요.');const matched=target?FAStore.latest().find(v=>v.requestId===target):candidates[0];if(target&&!matched)throw Error('첨부할 이력을 다시 선택하세요.');if(matched&&(C.norm(matched.record.customer)!==C.norm(record.customer)||[...matched.record.lots].map(C.norm).sort().join('|')!==[...record.lots].map(C.norm).sort().join('|')||(matched.record.mode&&record.mode&&matched.record.mode!==record.mode)))throw Error('선택한 이력과 Customer / Lot / 분석 구분이 다릅니다. 새 요청서로 첨부하세요.');if(matched){for(const u of record.units){const old=matched.record.units.find(v=>C.norm(v.sourceUnit)===C.norm(u.sourceUnit)&&C.norm(v.lot)===C.norm(u.lot));if(old?.manualPosition)u.manualPosition=C.clone(old.manualPosition);}if(matched.record.strips)record.strips=C.clone(matched.record.strips);}const item=await versionFor(record,matched?.requestId||sourceHash);await FAStore.merge([item.version]);results.push(item.version);}catch(e){errors.push(file.name+': '+e.message);}}renderList();if(results.length){$('uploadTarget').value='';open(results.at(-1));}status(`${results.length}개 요청서 저장. `+errors.join(' / '));$('files').value='';for(const v of results){try{await S.save(v);}catch(e){status('브라우저 이력 저장 완료. Firestore 저장 실패: '+e.message);break;}}});
$('new').onclick=()=>guard(async()=>{if(!canLeave())return;const id=crypto.randomUUID(),record={schema:1,customer:'MNT',devices:[],lots:[],date:new Date().toLocaleDateString('sv-SE'),mode:'NDFA',status:'Requested',sampleQtyText:'',fields:{},summaries:[],units:[],warnings:[],sourceCells:{},sourceFile:'신규 FA 요청서',sourceHash:id,originalAsset:'template.xlsx'};open({requestId:id,id:'',revision:0,record});dirty=true;});
$('save').onclick=()=>guard(saveCurrent);$('list').onclick=e=>{const b=e.target.closest('[data-open]');if(b&&canLeave()){open(FAStore.all().find(v=>v.id===b.dataset.open));$('editor').scrollIntoView({behavior:'smooth'});}};
for(const id of ['search','filterCustomer','filterStatus'])$(id).addEventListener(id==='filterStatus'?'change':'input',renderList);
$('editor').addEventListener('input',e=>{if(e.target.closest('#stripPanel'))return;dirty=true;if(e.target.dataset.summary!==undefined){const r=current.summaries[Number(e.target.dataset.summary)],value=e.target.value;if(e.target.dataset.bin)r.bins[e.target.dataset.bin]=value===''?'':Number(value);else {const k=e.target.dataset.key;r[k]=['input','good','fail','yield'].includes(k)?value===''?'':Number(value):value;}}if(e.target.dataset.unit!==undefined){const u=current.units[Number(e.target.dataset.unit)];if(e.target.dataset.test){u.results=u.results||{};u.results[e.target.dataset.test]=e.target.value;}else u[e.target.dataset.key]=e.target.value;}});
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
$('versions').onchange=()=>{if(canLeave())open(FAStore.all().find(v=>v.id===$('versions').value));};
$('blankTemplate').onclick=()=>guard(exportTemplate);
$('original').onclick=()=>guard(async()=>download(S.fromBase64(await S.getOriginal(current)),C.requestFilename(current,/\.xls$/i.test(current.originalFile||current.sourceFile)?'xls':'xlsx')));
$('download').onclick=()=>guard(async()=>{capture();if(!current.devices.length||!current.lots.length)throw Error('Device / Lot을 입력하세요.');await stripLookup;const reports=await reportList(requestId);await exportRequest(current,requestId,stripPositions,reports);});
$('sync').onclick=()=>guard(async()=>{const r=await S.saveAll(status);status(`Firestore ${r.count}개 이력 저장 · 실패 ${r.failed}개. 실패 이력은 브라우저에 유지됩니다.`);});
$('refresh').onclick=()=>guard(async()=>{if(!canLeave())return;const r=await S.load(status,true);renderList();status(`FA Firestore ${r.count}개 이력 조회 · 실패 ${r.failed}개`);});
$('backup').onclick=()=>download(JSON.stringify({schema:1,versions:FAStore.all()},null,2),'FA-history.json','application/json');
$('restore').onchange=()=>guard(async()=>{if(!canLeave())return;const f=$('restore').files[0];if(!f)return;const b=JSON.parse(await f.text());if(b.schema!==1||!Array.isArray(b.versions))throw Error('FA 백업 형식 오류');b.versions.forEach(FAStore.validate);await FAStore.merge(b.versions);renderList();status('FA 이력 백업 병합 완료. 원본 파일은 이 PC 또는 Firestore에 있어야 다운로드할 수 있습니다.');$('restore').value='';});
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

try{await FAStore.init(globalThis.FAInitial||[]);renderList();status(FAStore.latest().length+'개 FA 요청 이력을 불러왔습니다.');const p=new URLSearchParams(location.search),id=p.get('qaFA'),lot=p.get('qaLot');if(lot)$('search').value=lot;renderList();const linked=FAStore.all().find(v=>v.id===id)||FAStore.latest().find(v=>v.requestId===id);if(linked)open(linked);}catch(e){status('FA 이력 로드 실패: '+e.message);}

async function clearFAHistory(where){if(busy){status('진행 중인 작업이 끝난 뒤 다시 시도하세요.');return;}const name=where==='local'?'이 PC의 Local':where==='cloud'?'Firestore':'Local과 Firestore';if(!confirm(name+' FA 전체 Revision 및 저장 원본을 삭제할까요? 삭제한 이력은 되돌릴 수 없습니다.'))return;
 await guard(async()=>{for(const id of ['clearFALocal','clearFACloud','clearFAAll'])$(id).disabled=true;try{let count=0;if(where!=='local')count=await S.clearCloud((n,total)=>status(`FA Firestore 삭제 ${n}/${total}`));if(where!=='cloud'){await S.clearLocal();current=null;requestId='';dirty=false;activeStrip='';$('editor').hidden=true;$('files').value='';$('restore').value='';$('uploadTarget').value='';renderList();}status(name+' FA 삭제 완료.'+(where==='cloud'?' Local 이력은 유지됩니다. 전체 이력 Firestore 저장을 누르면 재등록됩니다.':where==='local'?' Firestore 이력은 유지됩니다. 새로고침으로 다시 불러올 수 있습니다.':' 기본 이력 자동 등록과 자동 복원을 중지했습니다.'));}catch(e){status('FA 삭제 실패: '+e.message+' · 일부 삭제되었을 수 있습니다. 같은 버튼으로 재시도하세요.');}finally{for(const id of ['clearFALocal','clearFACloud','clearFAAll'])$(id).disabled=false;}});
}
$('clearFALocal').onclick=()=>clearFAHistory('local');$('clearFACloud').onclick=()=>clearFAHistory('cloud');$('clearFAAll').onclick=()=>clearFAHistory('all');
window.addEventListener('storage',async e=>{if(e.key===FAStore.CHANGE_KEY&&!busy){await FAStore.reload();renderList();if(!FAStore.all().some(v=>v.requestId===requestId)){current=null;dirty=false;$('editor').hidden=true;}}});

guard(async()=>{
 const result=await S.load(status);
 renderList();
 const id=new URLSearchParams(location.search).get('qaFA');
 const linked=id&&FAStore.all().find(v=>v.id===id||v.requestId===id);
 if(linked&&!dirty)open(linked);
 if(result.failed)status('FA Firestore 조회 실패 '+result.failed+'건');
});
void loadDaily();
