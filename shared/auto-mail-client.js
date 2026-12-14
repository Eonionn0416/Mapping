(()=>{let qaHistoryDb;
function historyDb() {
 if (!qaHistoryDb) qaHistoryDb = new Promise((resolve, reject) => {
  const req = indexedDB.open('qa-report-client-history', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('entries');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
 }).catch(error => { qaHistoryDb = null; throw error; });
 return qaHistoryDb;
}
async function stored(mode, operation) {
 const db = await historyDb();
 return new Promise((resolve, reject) => {
  const tx = db.transaction('entries', mode);
  const request = operation(tx.objectStore('entries'));
  tx.oncomplete = () => resolve(request?.result);
  tx.onabort = () => reject(tx.error);
  tx.onerror = () => reject(tx.error);
 });
}
async function loadReceipts(key) {
 const prefix = key + ':';
 const legacy = localStorage.getItem(key);
 if (legacy !== null) {
  const ids = JSON.parse(legacy);
  await stored('readwrite', store => { for (const id of ids) store.put(true, prefix + id); });
  if (localStorage.getItem(key) === legacy) localStorage.removeItem(key);
 }
 const keys = await stored('readonly', store => store.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')));
 return new Set(keys.map(k => k.slice(prefix.length)));
}

const BASE='http://127.0.0.1:8790',TOKEN='c87aaf758f523e6df3729188e617089f0b2b45547ad1c6a0649017aec04a365b';window.QAReportCache={read:key=>stored('readonly',s=>s.get(key)),write:(key,value)=>stored('readwrite',s=>s.put(value,key))};// Reimport NPI workbooks once when the stored worksheet format changes.
const receiptKey=(group,path=location.pathname)=>group==='sanct'&&/(?:^|\/)cycle-lot\/$/.test(path)?'qa-automail-cycle-lot-v1':'qa-automail-'+group+(group==='npi'?'-v3':group==='dedicated'?'-v2':'-v1');
const workerMode=window.parent!==window&&new URLSearchParams(location.search).has('qaImportWorker');
window.QAAutoMail={start(group,ready,importer){
 if(!workerMode)return;
 let running=false;
 const status={textContent:'연결 대기'},key=receiptKey(group);async function perform(force=false){if(running||!ready())return;running=true;try{let seen=await loadReceipts(key);const r=await fetch(BASE+'/api/files?group='+group,{headers:{'X-QA-Token':TOKEN}});if(!r.ok)throw Error(r.status===400?'PC에서 실행 중인 연결 서버가 이전 버전입니다. v99 automation 파일을 로컬 설치 폴더에 덮어쓴 뒤 QA-Automail-Start.vbs를 다시 실행하세요. OneDrive 폴더 생성만으로는 해결되지 않습니다.':'연결 오류 '+r.status);const files=await r.json();const roots={meshold:'MES Hold/',sanct:'SAN cycle time/',qct:'QCT related/',sanpcb:'Sandisk Inventory/',sannbm:'Sandisk NBM report/',saninv:'Sandisk Inventory/',cycle:'Cycle time/',mclist:'MC List/',csr:'CSR/',csrmail:'CSR/DCC/',mntyield:'MNT Yield/',mntaoq:'MNT AOQ/',mntvm:'Austin WIP & Yield/Top 7 defect/',austintop7:'Austin WIP & Yield/Top 7 defect/',mntpo:'MNT PO/',daily:'Daily/',npi:'NPI status/',dedicated:'Dedicated machine/',rel:'MTK Rel/',hold:'MNT Hold/',mnt:'MNT/',mtk:'MTK/',austin:'Austin WIP & Yield/'};const root=roots[group];if(!root)throw Error('지원하지 않는 고객');const reportAllowed=item=>group==='dedicated'?/^MTK 지정 장비 등록_\d{6}\.xls[xm]$/i.test(item.name):group==='cycle'?/^ASSY_CT_START_\d+(?:_[a-f0-9]+)?\.csv$/i.test(item.name):group==='mclist'?/^SCK_EQUIP_LIST_BY_LOT\d+(?:_[a-f0-9]+)?\.csv$/i.test(item.name):group==='csr'?/^MTK CSR Gap analysis report \d{4}_WW\d{1,2}\.xlsx$/i.test(item.name):group==='csrmail'?/^dcc-[a-f0-9]+\.json$/i.test(item.name):group==='mntvm'?/^MNT_YLD_RPT_\d+.*\.csv$/i.test(item.name):group==='austintop7'?/^BDR_SCK_FC_ASSY_YIELD_\d{4}.*\.xlsx?$/i.test(item.name):group==='mntaoq'?/^Montage AOQ report[_ -]+(?:\d{8}|\d{6})(?:_[a-f0-9]{12})?\.(csv|xlsx|xls)$/i.test(item.name):group==='mntyield'?/^YIELD_SCMO31W_\d+.*\.(csv|xlsx|xls)$/i.test(item.name):group==='austin'?!/Top 7 defect/i.test(item.relative):true;const safeFiles=files.filter(item=>typeof item.relative==='string'&&reportAllowed(item)&&item.relative.replace(/\\/g,'/').startsWith(root)&&!item.relative.split(/[\\/]/).includes('..')&&(group!=='mnt'||/^(BUMP|ASSY)[-_ ]MNT.*\.xlsx?$/i.test(item.name)));if(files.length&&!safeFiles.length)throw Error('다른 고객 파일 수신 차단. QA-Automail-Start.vbs를 다시 실행해 연결 서버를 갱신하세요.');let n=0,empty=0;const failures=[];for(const item of safeFiles){if(!force&&seen.has(String(item.id)))continue;if(!ready())break;try{if(item.error)throw Error(item.error);status.textContent='가져오는 중: '+item.name;const f=await fetch(BASE+'/api/file?group='+encodeURIComponent(group)+'&path='+encodeURIComponent(item.relative),{headers:{'X-QA-Token':TOKEN}});if(!f.ok)throw Error(item.name+' 다운로드 실패');const result=await importer(new File([await f.blob()],item.name),item);await stored('readwrite', store => store.put(true, key + ':' + item.id));seen.add(String(item.id));if(result?.empty)empty++;else if(!result?.unchanged)n++;}catch(e){failures.push(item.name+': '+e.message);}}status.textContent=[n?n+'개 보고서 반영 완료':'신규 보고서 없음',empty?empty+'개 빈 보고서 확인':'',failures.length?'실패 '+failures.length+'개: '+failures.join(' / '):''].filter(Boolean).join(' · ');}catch(e){status.textContent='자동 연결 대기 / 실패: '+e.message;}finally{running=false;}}async function tick(force=false){
 const work=()=>perform(force);
 return navigator.locks?navigator.locks.request('qa-mail:'+group,work):work();
}const worker={tick,getStatus:()=>status.textContent};
 parent.QAImportHub?.register(window,group,worker,ready);
 return worker;
}};
window.QAAutoMail.pending=async (group,path)=>{
 const response=await fetch(BASE+'/api/files?group='+encodeURIComponent(group),{
  headers:{'X-QA-Token':TOKEN},signal:AbortSignal.timeout(12000)
 });
 if(!response.ok)throw Error('로컬 연결 오류 '+response.status);
 const seen=await loadReceipts(receiptKey(group,path));
 return (await response.json()).some(item=>!seen.has(String(item.id)));
};
window.QAAutoMail.dedicatedWorkbook=async()=>{
 const headers={'X-QA-Token':TOKEN},signal=AbortSignal.timeout(20000);
 const response=await fetch(BASE+'/api/files?group=dedicated',{headers,signal});
 if(!response.ok)throw Error('로컬 QA 연결에서 장비 Excel 목록을 읽을 수 없습니다.');
 const file=(await response.json()).find(item=>/^MTK 지정 장비 등록_\d{6}\.xlsx$/i.test(item.name)&&item.relative==='Dedicated machine/'+item.name);
 if(!file)throw Error('OneDrive의 최신 .xlsx 장비 등록표를 찾을 수 없습니다.');
 const original=await fetch(BASE+'/api/file?group=dedicated&path='+encodeURIComponent(file.relative),{headers,signal});
 if(!original.ok)throw Error('원본 Excel을 불러오지 못했습니다.');
 return {name:file.name,bytes:await original.arrayBuffer()};
};
window.QAAutoMail.startMany=entries=>{
 if(workerMode)for(const entry of entries)QAAutoMail.start(entry.group,entry.ready,entry.importer);
};
})();
