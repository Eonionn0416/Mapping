const $=s=>document.querySelector(s);
window.mntWorkers=new Map();
const frames={},fitFrames={},tabs=['Lot 통합 조회','Weekly Trend','VM Yield','CPK Trend','PO History'];
let active=1,busy=false,uploadTarget;
function selectTab(index){
 active=index;if(index>0)$("#reportType").value=index<3?"yield":index===3?"cpk":"po";[...$('nav').children].forEach((b,i)=>b.setAttribute('aria-current',i===index));
 $('form').hidden=index!==0;$('#extra').hidden=index!==0;
 for(const [k,f] of Object.entries(frames))f.hidden=k!==(index<3?'yield':index===3?'cpk':'po');
 const doc=frames.yield?.contentDocument;doc?.body?.classList.toggle('lookup',index===0);
 doc?.getElementById(['lotTab','weeklyTab','vmTab'][index])?.click();
 requestAnimationFrame(()=>fitFrames[index<3?'yield':index===3?'cpk':'po']?.());
}
tabs.forEach((t,i)=>{const b=document.createElement('button');b.textContent=t;b.onclick=()=>selectTab(i);$('nav').append(b)});
for(const [key,path] of Object.entries({yield:'mnt-yield-trend',cpk:'mnt-cpk-trend',po:'mnt-po-history'})){
 const f=document.createElement('iframe');frames[key]=f;f.title=path;f.src='../'+path+'/?mntHub=1&v=20261203-stage-offset-labels';
 f.onload=()=>{const d=f.contentDocument;const style=d.createElement('style');style.textContent='body{background:transparent!important}main{padding:0!important;margin:0!important;max-width:none!important}.lookup #drop,.lookup .report-download,.lookup #lotPanel>.filters,.lookup #lotPanel>h2,body:has(#lotTab) nav{display:none!important}a[href*="customer-quality-trend"],main h1,#lotTab,#weeklyTab,#vmTab,#lotPanel #lot,#lotPanel #find{display:none!important}';d.head.append(style);
 const upload=d.querySelector('#drop,#dropZone,.upload');
 if(upload){
  const tools=d.createElement('div');
  tools.className='upload-actions';
  for(const id of ['reload','sync','export','exportBtn']){
   const button=d.getElementById(id);if(button&&upload.contains(button))tools.append(button);
  }
  if(tools.children.length)upload.before(tools);
  upload.style.setProperty('display','none','important');
  const status=upload.querySelector('[role=status]')||upload.querySelector('#status');
  if(status)new MutationObserver(()=>{
   if(uploadTarget===key)$('#uploadStatus').textContent=status.textContent;
  }).observe(status,{childList:true,subtree:true,characterData:true});
 }
 const main=d.querySelector('main')||d.body;
 if(key==='cpk'){
  d.documentElement.style.overflow='hidden';
  d.body.style.overflow='hidden';
 }
 const fit=()=>{
  if(f.hidden)return;
  const rect=main.getBoundingClientRect();
  const height=Math.ceil(rect.top+Math.max(rect.height,main.scrollHeight))+24+'px';
  if(f.style.height!==height)f.style.height=height;
 };
 fitFrames[key]=fit;
 new ResizeObserver(fit).observe(main);
 if(key==='cpk')new MutationObserver(()=>requestAnimationFrame(fit)).observe(main,{childList:true,subtree:true});
 selectTab(active);
 fit();
 };
 $('#frames').append(f);
}
selectTab(active);
$('#reportFiles').onchange=e=>{
 const source=e.target,key=$('#reportType').value;
 if(!source.files.length)return;
 const target=frames[key]?.contentDocument?.getElementById(key==='cpk'?'excelFiles':'files');
 if(!target){$('#uploadStatus').textContent='보고서 화면을 불러오는 중입니다.';source.value='';return;}
 if(key!=='yield'&&[...source.files].some(file=>!/\.xlsx?$/i.test(file.name))){
  $('#uploadStatus').textContent='이 보고서는 Excel 파일을 선택하세요.';source.value='';return;
 }
 uploadTarget=key;
 $('#uploadStatus').textContent='보고서를 반영하는 중입니다.';
 target.files=source.files;
 target.dispatchEvent(new Event('change',{bubbles:true}));
 source.value='';
};
async function collect(){
 if(busy)return;busy=true;$('#check').disabled=true;const results=[];
 try{for(const key of ['mntyield','mntvm','mnt','mntpo','mclist']){
 const task=mntWorkers.get(key);if(!task?.ready()){results.push(key+' 준비 중');continue}
 $('#status').textContent=key+' 확인 중';await task.worker.tick();results.push(key+' '+task.worker.getStatus())
 }}finally{$('#status').textContent=results.join(' · ');busy=false;$('#check').disabled=false}
}
$('#check').onclick=collect;setTimeout(collect,4000);setInterval(collect,60000);
$('form').onsubmit=e=>{e.preventDefault();const q=$('form input').value.trim().toUpperCase();if(!q)return;
 const d=frames.yield.contentDocument;if(d.getElementById('lot')){d.getElementById('lot').value=q;d.getElementById('find').click()}
 const box=$('#extra');box.replaceChildren();for(const [key,title,headers] of [['po','PO',['Date','Device','Lot','Wafer Lot','WO','Qty']],['cpk','CPK',['Device','Item','CPK','PPK']]]){
 const h=document.createElement('h3');h.textContent=title;box.append(h);const rows=frames[key].contentWindow.mntFindLot?.(q);
 if(!rows?.length){box.append(document.createTextNode(rows?'일치하는 Lot 기록 없음':'보고서 불러오는 중'));continue}
 const table=document.createElement('table');for(const row of [headers,...rows]){const tr=table.insertRow();for(const value of row)tr.insertCell().textContent=value??'—'}box.append(table)
 }};
