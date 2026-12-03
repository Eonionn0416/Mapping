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

const BASE='http://127.0.0.1:8790',TOKEN='c87aaf758f523e6df3729188e617089f0b2b45547ad1c6a0649017aec04a365b';window.QAReportCache={read:key=>stored('readonly',s=>s.get(key)),write:(key,value)=>stored('readwrite',s=>s.put(value,key))};window.QAAutoMail={start(group,ready,importer,options={}){let running=false;const box=document.createElement('div');box.className='panel';box.innerHTML='<strong>'+ (options.label||(group==='rel'?'REL 폴더 자동 가져오기':group==='hold'?'Hold 폴더 가져오기':'Outlook 자동 가져오기')) +'</strong> <button type="button">지금 확인</button> <span role="status">연결 대기</span>';if(!options.hidden)document.querySelector('main')?.prepend(box);const status=box.querySelector('span'),key='qa-automail-'+group+'-v1';async function perform(force=false){if(running||!ready())return;running=true;try{let seen=await loadReceipts(key);const r=await fetch(BASE+'/api/files?group='+group,{headers:{'X-QA-Token':TOKEN}});if(!r.ok)throw Error(r.status===400?'PC에서 실행 중인 연결 서버가 이전 버전입니다. v99 automation 파일을 로컬 설치 폴더에 덮어쓴 뒤 QA-Automail-Start.vbs를 다시 실행하세요. OneDrive 폴더 생성만으로는 해결되지 않습니다.':'연결 오류 '+r.status);const files=await r.json();const roots={meshold:'MES Hold/',sanct:'SAN cycle time/',qct:'QCT related/',sanpcb:'Sandisk Inventory/',sannbm:'Sandisk NBM report/',saninv:'Sandisk Inventory/',cycle:'Cycle time/',mclist:'MC List/',csr:'CSR/',csrmail:'CSR/DCC/',mntyield:'MNT Yield/',mntvm:'Austin WIP & Yield/Top 7 defect/',austintop7:'Austin WIP & Yield/Top 7 defect/',mntpo:'MNT PO/',daily:'Daily/',npi:'NPI status/',rel:'MTK Rel/',hold:'MNT Hold/',mnt:'MNT/',mtk:'MTK/',austin:'Austin WIP & Yield/'};const root=roots[group];if(!root)throw Error('지원하지 않는 고객');const reportAllowed=item=>group==='cycle'?/^ASSY_CT_START_\d+(?:_[a-f0-9]+)?\.csv$/i.test(item.name):group==='mclist'?/^SCK_EQUIP_LIST_BY_LOT\d+(?:_[a-f0-9]+)?\.csv$/i.test(item.name):group==='csr'?/^MTK CSR Gap analysis report \d{4}_WW\d{1,2}\.xlsx$/i.test(item.name):group==='csrmail'?/^dcc-[a-f0-9]+\.json$/i.test(item.name):group==='mntvm'?/^MNT_YLD_RPT_\d+.*\.csv$/i.test(item.name):group==='austintop7'?/^BDR_SCK_FC_ASSY_YIELD_\d{4}.*\.xlsx?$/i.test(item.name):group==='mntyield'?/^YIELD_SCMO31W_\d+.*\.(csv|xlsx|xls)$/i.test(item.name):group==='austin'?!/Top 7 defect/i.test(item.relative):true;const safeFiles=files.filter(item=>typeof item.relative==='string'&&reportAllowed(item)&&item.relative.replace(/\\/g,'/').startsWith(root)&&!item.relative.split(/[\\/]/).includes('..')&&(group!=='mnt'||/^(BUMP|ASSY)[-_ ]MNT.*\.xlsx?$/i.test(item.name)));if(files.length&&!safeFiles.length)throw Error('다른 고객 파일 수신 차단. QA-Automail-Start.vbs를 다시 실행해 연결 서버를 갱신하세요.');let n=0,empty=0;const failures=[];for(const item of safeFiles){if(!force&&seen.has(String(item.id)))continue;if(!ready())break;try{if(item.error)throw Error(item.error);status.textContent='가져오는 중: '+item.name;const f=await fetch(BASE+'/api/file?group='+encodeURIComponent(group)+'&path='+encodeURIComponent(item.relative),{headers:{'X-QA-Token':TOKEN}});if(!f.ok)throw Error(item.name+' 다운로드 실패');const result=await importer(new File([await f.blob()],item.name),item);await stored('readwrite', store => store.put(true, key + ':' + item.id));seen.add(String(item.id));if(result?.empty)empty++;else n++;}catch(e){failures.push(item.name+': '+e.message);}}status.textContent=[n?n+'개 보고서 반영 완료':'신규 보고서 없음',empty?empty+'개 빈 보고서 확인':'',failures.length?'실패 '+failures.length+'개: '+failures.join(' / '):''].filter(Boolean).join(' · ');}catch(e){status.textContent='자동 연결 대기 / 실패: '+e.message;}finally{running=false;}}async function tick(force=false){
 const work=()=>perform(force);
 return navigator.locks?navigator.locks.request('qa-mail:'+group,work):work();
}box.querySelector('button').textContent=options.buttonText||'지금 확인';box.querySelector('button').onclick=()=>{options.onManual?.();return tick(!!options.forceOnClick);};if(!options.manual){setTimeout(tick,3000);setInterval(tick,60000);}return {tick,getStatus:()=>status.textContent};}};
window.QAAutoMail.pending=async group=>{
 const response=await fetch(BASE+'/api/files?group='+encodeURIComponent(group),{
  headers:{'X-QA-Token':TOKEN},signal:AbortSignal.timeout(12000)
 });
 if(!response.ok)throw Error('로컬 연결 오류 '+response.status);
 const seen=await loadReceipts('qa-automail-'+group+'-v1');
 return (await response.json()).some(item=>!seen.has(String(item.id)));
};
window.QAAutoMail.startMany=function(entries,options={}){
 const box=document.createElement('div');box.className='panel';const title=document.createElement('strong'),button=document.createElement('button'),status=document.createElement('span');title.textContent=options.label||'자동 가져오기';button.type='button';button.textContent='지금 확인';status.setAttribute('role','status');status.textContent='연결 대기';box.style.cssText='display:flex;align-items:center;flex-wrap:wrap;gap:12px';box.append(title,button,status);if(!options.hidden)document.querySelector('main')?.prepend(box);
 const tasks=entries.map(e=>({...e,worker:window.QAAutoMail.start(e.group,e.ready,e.importer,{hidden:true,manual:true})}));let running=false;
 async function run(){if(running||tasks.some(t=>!t.ready()))return;running=true;button.disabled=true;const results=[];try{for(const t of tasks){status.textContent=t.label+' 확인 중…';await t.worker.tick(!!options.forceOnClick);results.push(t.label+': '+t.worker.getStatus());}status.textContent=results.join(' / ');}finally{running=false;button.disabled=false;}}
 button.onclick=run;setTimeout(run,3000);setInterval(run,60000);return {run};
};})();
const qaWorkerParams=new URLSearchParams(location.search);
if(window.parent!==window && qaWorkerParams.has('qaImportWorker')){
 const start=QAAutoMail.start.bind(QAAutoMail);
 QAAutoMail.start=(group,ready,importer,options={})=>{
  const worker=start(group,ready,importer,{...options,manual:true,hidden:true});
  parent.QAImportHub.register(window,group,worker,ready);
  return worker;
 };
 QAAutoMail.startMany=entries=>{for(const e of entries)QAAutoMail.start(e.group,e.ready,e.importer);};
}else if(window.parent!==window && qaWorkerParams.has('mntHub')){
 const start=QAAutoMail.start.bind(QAAutoMail);
 const register=(group,ready,importer,options={})=>{
  const worker=start(group,ready,importer,{...options,manual:true,hidden:true});
  parent.mntWorkers.set(group,{worker,ready});return worker;
 };
 QAAutoMail.start=register;
 QAAutoMail.startMany=entries=>{for(const e of entries)register(e.group,e.ready,e.importer)};
}

else {
 const start=QAAutoMail.start.bind(QAAutoMail);
 const startMany=QAAutoMail.startMany.bind(QAAutoMail);
 QAAutoMail.start=(group,ready,importer,options={})=>start(group,ready,importer,{...options,hidden:true});
 QAAutoMail.startMany=(entries,options={})=>startMany(entries,{...options,hidden:true});
}
