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
 const status = document.createElement('span');
 status.setAttribute('role','status');
 status.textContent = '로컬 연결 대기';
 const details = document.createElement('details');
 details.style.flexBasis = '100%';
 details.open = true;
 details.innerHTML = '<summary>시스템별 가져오기 상태</summary><ul class="qa-import-status-list"></ul>';
 box.append(heading,status,details);
 const main = document.querySelector('main');
 const header = main.querySelector('header');
 if(header)header.after(box);else main.prepend(box);
 const list = details.querySelector('ul');
 const systems = routes.map(([name,path])=>({
  name, links:[path], paths:[path]
 })).filter(system=>!system.name.startsWith('MNT ')||system.name==='MNT Hold');
 systems.find(system=>system.name==='Commonality').links.push('cycle-lot/');
 systems.splice(systems.findIndex(system=>system.name==='MNT Hold'),0,{
  name:'MNT Trend',links:['mnt-trend/'],paths:['mnt-yield-trend/','mnt-cpk-trend/','mnt-po-history/']
 });
 const byRoute = new Map();
 for(const system of systems){
  system.cards = system.links.flatMap(path=>[...main.querySelectorAll('a[href="./apps/'+path+'"]')].map(card=>{
   const result = document.createElement('span');
   result.className = 'qa-import-card-result';
   card.append(result);
   return {card,result,href:card.getAttribute('href')};
  }));
  system.parts = new Map(system.paths.map(path=>[path,{percent:0}]));
  for(const path of system.paths)byRoute.set(path,system);
  const item = document.createElement('li');
  const label = document.createElement('strong');
  label.textContent = system.name;
  const bar = document.createElement('progress');
  bar.max = 100;
  bar.setAttribute('aria-label',system.name+' 가져오기 진행률');
  const description = document.createElement('span');
  description.className = 'qa-import-description';
  const segment = document.createElement('div');
  segment.className = 'qa-import-segment';
  segment.tabIndex = 0;
  segment.append(bar,description);
  item.append(label,segment);
  list.append(item);
  Object.assign(system,{bar,description});
 }
 function paint(system){
  const parts = [...system.parts.values()];
  const progress = Math.floor(parts.reduce((sum,part)=>sum+part.percent,0)/parts.length);
  const complete = parts.every(part=>part.percent===100);
  const failed = parts.some(part=>part.failed);
  const updated = parts.some(part=>part.updated);
  const paused = parts.some(part=>part.message?.startsWith('자동 가져오기 일시 중지'));
  const resultText = paused?'자동 가져오기 일시 중지':failed?'확인 실패':updated?'보고서 반영 완료':'신규 보고서 없음';
  system.bar.value = progress;
  system.description.textContent = complete
   ?parts.map(part=>part.message).filter(Boolean).join(' / ')
   :parts.find(part=>part.percent>0&&part.percent<100)?.message||'확인 대기';
  system.bar.parentElement.title = system.name+' '+progress+'% · '+system.description.textContent;
  system.bar.parentElement.setAttribute('aria-label',system.bar.parentElement.title);
  system.bar.parentElement.dataset.failed = String(failed);
  for(const {card,result,href} of system.cards){
   if(complete){
    card.setAttribute('href',href);
    card.removeAttribute('aria-disabled');
   }else{
    card.removeAttribute('href');
    card.setAttribute('aria-disabled','true');
   }
   result.textContent = complete?resultText:'확인 중';
  }
 }
 function setRoute(path,percent,message,flags={}){
  const system = byRoute.get(path);
  system.parts.set(path,{percent,message,...flags});
  paint(system);
 }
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
   for(const [index,group] of groups.entries()){
    setRoute(path,40+Math.floor(59*index/groups.length),group+' 가져오는 중…');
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
  running = true;
  status.textContent = '로컬 파일 확인 중…';
  for(const system of systems){
   for(const path of system.paths)system.parts.set(path,{percent:0});
   paint(system);
  }
  try {
   for(const [name,path,groups] of routes){
    status.textContent = name+' 확인 중…';
    if(groups.includes('npi')&&localStorage.getItem('qa-npi-import-paused')==='1'){
     setRoute(path,100,'자동 가져오기 일시 중지 · NPI Excel 첨부 시 재개');
     continue;
    }
    setRoute(path,15,'신규 파일 확인 중…');
    const result = await Promise.allSettled(groups.map(group=>QAAutoMail.pending(group)));
    const pending = groups.filter((_,i)=>result[i].status==='fulfilled'&&result[i].value);
    const failures = result.flatMap((r,i)=>r.status==='rejected'?[groups[i]+' · '+r.reason.message]:[]);
    if(result.every(r=>r.status==='rejected') && name==='Commonality' && result.every(r=>r.reason instanceof TypeError)){
     throw Error('로컬 QA 연결 서버에 접속할 수 없습니다. Outlook과 QA-Automail-Start.vbs 실행 상태를 확인하세요.');
    }
    const imported = pending.length?await importRoute(path,pending):'신규 파일 없음';
    setRoute(path,100,[imported,...failures].join(' / '),{
     updated:imported.includes('반영 완료'),
     failed:failures.length>0||imported.includes('실패')||imported.includes('연결 대기')
    });
   }
   const errors = systems.filter(system=>[...system.parts.values()].some(part=>part.failed)).length;
   const updated = systems.filter(system=>[...system.parts.values()].some(part=>part.updated)).length;
   status.textContent = errors?errors+'개 시스템 확인 필요 · 상세 상태를 확인하세요':updated?updated+'개 시스템 반영 완료':'신규 파일 없음';
  } catch(error) {
   status.textContent = error.message;
   for(const system of systems)for(const [path,part] of system.parts){
    if(part.percent<100)setRoute(path,100,error.message,{failed:true});
   }
  } finally {
   running = false;
  }
 }
 run();
 setInterval(run,60000);
})();
