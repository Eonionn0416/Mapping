(() => {
 const routes = [
  ['Commonality','commonality/',['mclist','cycle','sanct']],
  ['Customer Hold','mes-hold/',['meshold']],
  ['NPI Status','npi-status/',['npi']],
  ['MTK','mtk-yield-trend/',['mtk']],
  ['MNT Yield / VM','mnt-yield-trend/',['mntyield','mntvm']],
  ['MNT CPK','mnt-cpk-trend/',['mnt']],
  ['MNT PO','mnt-po-history/',['mntpo']],
  ['MNT Hold','mnt-hold-list/',['hold']],
  ['Austin','austin-wip-ft-status/',['austin','austintop7']],
  ['Sandisk','customer-reports/',['sannbm','saninv','sanpcb']],
  ['QCT','customer-reports/?report=qct',['qct']],
  ['Reliability','rel-schedule-alert/',['rel']],
  ['CSR','csr-gap/',['csr','csrmail']],
  ['Daily Tracker','daily-tracker/',['daily']]
 ];
 const box = document.createElement('section');
 box.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:14px 16px;margin:14px 0;background:white;border:1px solid #c9daeb;border-radius:10px';
 const heading = document.createElement('strong');
 heading.textContent = 'QA 보고서 자동 가져오기';
 const button = document.createElement('button');
 button.type = 'button';
 button.textContent = '지금 확인';
 const status = document.createElement('span');
 status.setAttribute('role','status');
 status.textContent = '로컬 연결 대기';
 const details = document.createElement('details');
 details.style.flexBasis = '100%';
 details.innerHTML = '<summary>시스템별 가져오기 상태</summary><ul></ul>';
 box.append(heading,button,status,details);
 const main = document.querySelector('main');
 const header = main.querySelector('header');
 if(header)header.after(box);else main.prepend(box);
 const list = details.querySelector('ul');
 let current, running = false;
 window.QAImportHub = {
  register(source, group, worker, ready) {
   if(current?.frame.contentWindow === source && current.expected.includes(group)){
    current.workers.set(group,{worker,ready});
   }
  }
 };
 const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
 async function importRoute(path, groups) {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = 'QA 보고서 가져오기 작업';
  const url = new URL('./apps/'+path,location.href);
  url.searchParams.set('qaImportWorker','1');
  frame.src = url.href;
  const workers = new Map();
  current = {frame,workers,expected:groups};
  document.body.append(frame);
  try {
   const reports = [];
   const deadline = Date.now()+45000;
   while(Date.now()<deadline && groups.some(group=>!workers.get(group)?.ready()))await wait(300);
   for(const group of groups){
    const task = workers.get(group);
    if(!task?.ready()){
     reports.push(group+' 준비 실패 (로그인 또는 시스템 상태 확인)');
     continue;
    }
    try{
     await task.worker.tick();
     reports.push(group+' · '+task.worker.getStatus());
    }catch(error){reports.push(group+' 실패 · '+error.message);}
   }
   return reports.join(' / ');
  } finally {
   current = null;
   frame.remove();
  }
 }
 async function run() {
  if(running)return;
  running = button.disabled = true;
  status.textContent = '로컬 파일 확인 중…';
  list.replaceChildren();
  let errors = 0, updated = 0;
  try {
   for(const [name,path,groups] of routes){
    status.textContent = name+' 확인 중…';
    const result = await Promise.allSettled(groups.map(group=>QAAutoMail.pending(group)));
    const pending = groups.filter((_,i)=>result[i].status==='fulfilled'&&result[i].value);
    const failures = result.flatMap((r,i)=>r.status==='rejected'?[groups[i]+' · '+r.reason.message]:[]);
    if(result.every(r=>r.status==='rejected') && name==='Commonality' && result.every(r=>r.reason instanceof TypeError)){
     throw Error('로컬 QA 연결 서버에 접속할 수 없습니다. Outlook과 QA-Automail-Start.vbs 실행 상태를 확인하세요.');
    }
    const imported = pending.length?await importRoute(path,pending):'신규 파일 없음';
    const item = document.createElement('li');
    item.textContent = [name+' · '+imported,...failures].join(' / ');
    list.append(item);
    updated += Number(imported.includes('반영 완료'));
    errors += Number(failures.length>0 || imported.includes('실패') || imported.includes('연결 대기'));
   }
   status.textContent = errors?errors+'개 시스템 확인 필요 · 상세 상태를 확인하세요':updated?updated+'개 시스템 반영 완료':'신규 파일 없음';
  } catch(error) {
   status.textContent = error.message;
  } finally {
   running = button.disabled = false;
  }
 }
 button.onclick = run;
 run();
 setInterval(run,60000);
})();
