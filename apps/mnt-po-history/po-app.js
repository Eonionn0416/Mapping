function defaultPeriod(now=new Date()){
 const fmt=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
 const start=new Date(now.getFullYear(),now.getMonth()-3,1);
 start.setDate(Math.min(now.getDate(),new Date(start.getFullYear(),start.getMonth()+1,0).getDate()));
 return {from:fmt(start),to:fmt(now)};
}
function resetPeriod(){const period=defaultPeriod();$('from').value=period.from;$('to').value=period.to;}
const $=id=>document.getElementById(id),C=MNTPO,STORE='qa-mnt-po-v1';let rows=C.merge(MNTPOInitial,legacyRows()),visible=[],busy=false;
const cloud=()=>import('../../shared/qa-cloud.js?v=85');
function message(s){$('status').textContent=s;}
function legacyRows(){
 try{return JSON.parse(localStorage.getItem(STORE)||'[]')}catch{return []}
}
async function cache(){
 try{await QAReportCache.write(STORE,rows);return true}catch{return false}
}
function bars(id,data){const box=$(id);box.replaceChildren();const max=Math.max(1,...data.map(x=>x[1]));for(const [label,n] of data){const div=document.createElement('div');div.className='bar-row';const name=document.createElement('span'),bar=document.createElement('i'),value=document.createElement('b');name.textContent=label;bar.style.width=(n/max*100)+'%';value.textContent=n.toLocaleString();div.append(name,bar,value);box.append(div);}if(!data.length)box.textContent='조회 결과 없음';}
function render(){const includes=(x,q)=>String(x).toLowerCase().includes(q.toLowerCase());visible=rows.filter(r=>includes(r.device,$('device').value)&&includes(r.lot+' '+r.waferLot,$('lot').value)&&(!$('process').value||r.process===$('process').value)&&(!$('from').value||r.date>=$('from').value)&&(!$('to').value||r.date<=$('to').value)).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(b.receivedAt||'').localeCompare(String(a.receivedAt||''))||String(b.wo||'').localeCompare(String(a.wo||'')));$('count').textContent=`${visible.length} / ${rows.length} WO·Lot`;const s=C.stats(visible);bars('monthly',s.months);bars('lotsChart',s.lots);bars('unitsChart',C.stats(visible.filter(r=>r.quantityUnit==='Unit')).units);bars('wafersChart',C.stats(visible.filter(r=>r.quantityUnit==='Wafer')).units);const table=document.createElement('table'),head=document.createElement('thead'),body=document.createElement('tbody'),headers=['Date',...new Set(visible.flatMap(r=>Object.keys(r.fields))),'Quantity Unit','Source File'];const tr=document.createElement('tr');for(const h of headers){const th=document.createElement('th');th.textContent=h;tr.append(th);}head.append(tr);for(const r of visible){const tr=document.createElement('tr');for(const h of headers){const td=document.createElement('td');td.textContent=h==='Date'?r.date:h==='Source File'?r.file:h==='Quantity Unit'?r.quantityUnit:r.fields[h]||'';tr.append(td);}body.append(tr);}table.append(head,body);$('table').replaceChildren(table);}
function processOptions(){const selected=$('process').value;$('process').replaceChildren(new Option('전체 공정',''),...[...new Set(rows.map(r=>r.process))].sort().map(v=>new Option(v,v)));$('process').value=selected;}
async function importFile(file,meta={}){if(busy)throw Error('저장 중입니다. 잠시 후 다시 시도하세요.');busy=true;try{const w=XLSX.read(await file.arrayBuffer(),{type:'array'}),added=C.parse(w.SheetNames.map(name=>({name,rows:XLSX.utils.sheet_to_json(w.Sheets[name],{header:1,defval:'',raw:false})})),{file:file.name,receivedAt:meta.receivedAt||new Date().toISOString()});if(!added.length)throw Error('가져올 PO 기록을 찾지 못했습니다.');
await (await cloud()).savePO(added);
rows=C.merge(rows,added);
const cached=await cache();
processOptions();render();
message(file.name+(cached?' · Firestore / 브라우저 저장 완료':' · Firestore 저장 완료 · 브라우저 캐시 실패'));}catch(e){message('저장 확인 필요: '+e.message);throw e;}finally{busy=false;}}
async function files(list){for(const f of list)try{await importFile(f);}catch{}}
$('files').onchange=e=>files(e.target.files);const upload=document.querySelector('.upload');upload.ondragover=e=>e.preventDefault();upload.ondrop=e=>{e.preventDefault();files(e.dataTransfer.files);};
for(const id of ['device','lot','process','from','to'])$(id).addEventListener('input',render);
$('reset').onclick=()=>{for(const id of ['device','lot','process'])$(id).value='';resetPeriod();render();};
$('sync').onclick=async()=>{if(busy)return;busy=true;try{const api=await cloud();rows=C.merge(rows,await api.rows('mntPORecords'));await api.savePO(rows);await cache();processOptions();render();message('Local / Firestore 동기화 완료');}catch(e){message('Firestore 동기화 실패: '+e.message);}finally{busy=false;}};
$('export').onclick=()=>{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.json_to_sheet(visible.map(r=>({Date:r.date,...r.fields,'Quantity Unit':r.quantityUnit,'Source File':r.file}))),'MNT PO');XLSX.writeFile(w,'MNT_PO_History.xlsx');};
try{rows=C.merge(rows,(await QAReportCache.read(STORE))||[])}catch{}
resetPeriod();$('lot').value=new URLSearchParams(location.search).get('qaLot')||'';processOptions();render();message('저장 이력을 불러왔습니다.');
try{rows=C.merge(rows,await(await cloud()).rows('mntPORecords'));await cache();processOptions();render();}catch(e){message('Local 이력 표시 중 · Firestore 조회 실패: '+e.message);}

QAAutoMail.start('mntpo',()=>!busy,importFile,{label:'MNT PO 자동 가져오기'});
window.mntFindLot=q=>rows.filter(r=>[r.lot,r.waferLot].some(v=>String(v||'').trim().toUpperCase()===q)).map(r=>[r.date,r.device,r.lot,r.waferLot,r.wo,r.quantity]);

