import {pickChart,pickTable} from '../../shared/trend-selection.js?v=20261202-mnt';
import {show as showEquipment,ingest as ingestEquipment} from '../../shared/equipment-store.js?v=118';
import * as Archive from './report-archive.js?v=20261214-quarter';
import {aoqFileDate} from './aoq-core.js?v=20261214';
import {mountAOQ} from './aoq.js?v=20261214';
import {mountQuarter} from './quarter.js?v=20261216-daily-default';
import {mountDaily,dailyLotTable,makeDailyPanel} from './daily.js?v=20261229-daily-basis';
import {dailyFilename,dailyCollection,dailyType,parseDaily,mergeDaily,dailyWindow,dailyLotMatches} from './daily-core.js?v=20261228';
import {mountVM} from './vm.js?v=20261216-mnt-daily';
import {yieldAxis,yieldReferences,referenceLines,yieldNumbers} from './yield-chart.js?v=20261211-weekly-qty';
import * as C from './core.js?v=102';
import {connection,rows as cloudRows,hash} from '../../shared/qa-cloud.js?v=85';
import {doc,writeBatch} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js';
const $=id=>document.getElementById(id),STORE='qa-mnt-yield-v1',esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),fmt=v=>v==null?'—':typeof v==='number'?v.toLocaleString(undefined,{maximumFractionDigits:3}):v;let data=[],charts=[],busy=false;
try{data=C.merge(JSON.parse(localStorage.getItem(STORE)||'[]'));}catch{}
try{data=C.merge(data,(await QAReportCache.read(STORE))||[]);}catch{}
async function cacheWeekly(){
 try{await QAReportCache.write(STORE,data);}catch{}
}

const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'),today=new Date(),start=new Date(today);start.setMonth(start.getMonth()-2);$('from').value=iso(start);$('to').value=iso(today);
function table(head,rs){return '<div class="wrap"><table><thead><tr>'+head.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+rs.map(r=>'<tr>'+r.map(v=>'<td>'+esc(fmt(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
const vmUI=mountVM({esc,table,fmt,onChange:lot});
let dailyData=[],dailyBusy=false;
const [dailyFrom,dailyTo]=dailyWindow();
const dailyUI=mountDaily({lots:()=>dailyData,table,fmt,from:dailyFrom,to:dailyTo,weeklyFrom:iso(start)});
let lotDailyUI;
const quarterUI=mountQuarter({lots:()=>data,dailyLots:()=>dailyData,table});
const aoqUI=mountAOQ({lots:()=>data,table});
function render(){
 if(!$('minScale').checkValidity()){$('minScale').reportValidity();return;}
 charts.forEach(c=>c.destroy());charts=[];$('charts').replaceChildren();
 const resets=[],reset=document.createElement('button');reset.className='sheet-reset';reset.textContent='전체 보기';
 reset.onclick=()=>resets.forEach(f=>f());$('charts').append(reset);
 const q=C.norm($('device').value),selected=data.filter(r=>r.date>=$('from').value&&r.date<=$('to').value&&C.norm([r.device,r.pk,r.lead].join(' ')).includes(q)),groups=new Map();
 for(const w of C.weekly(selected,$('trendGroup').value)){if(!groups.has(w.groupKey))groups.set(w.groupKey,[]);groups.get(w.groupKey).push(w);}
 for(const ww of groups.values()){
  const r=ww[0],box=document.createElement('article');box.className='card per-trend-pair';
  box.innerHTML='<div class="trend-left"><h2>'+esc($('trendGroup').value==='ld'?'LD '+r.lead:r.device+' · PK '+r.pk+' · LEAD '+r.lead)+'</h2><h3>공정 수율 · 2nd / 3rd / EVI</h3><div class="chart"><canvas></canvas></div><h3>Assy %</h3><div class="chart"><canvas></canvas></div>'+table(['Week (목~수)','In Qty','Out Qty',...C.stages.map(s=>s[1])],[...ww].reverse().map(w=>[w.start+' ~ '+w.end,w.flows.assy.input,w.flows.assy.output,...C.stages.map(([k])=>w.rates[k])]))+'</div>';
  const detail=document.createElement('div');detail.className='trend-detail';box.append(detail);$('charts').append(box);
  const allWeek={...ww[0],end:ww.at(-1).end,rows:ww.flatMap(w=>w.rows),flows:Object.fromEntries(C.stages.map(([k])=>[k,{count:ww.reduce((n,w)=>n+w.flows[k].count,0)}]))};
  const panels=[{stages:C.stages.slice(0,3),colors:['#1498e4','#13b8ca','#891ec5']},{stages:C.stages.filter(([k])=>k==='assy'),colors:['#e02aae']}];
  const controls=[];
  function draw(week,stage){
   const rows=showWeeklyLots(week,stage,detail);
   pickTable(detail.querySelector('table'),{onSelect:indices=>{
    const lots=new Set(indices.map(i=>rows[i]));
    controls.forEach((control,p)=>control.selectWhere((i,j)=>ww[i].rows.some(row=>lots.has(row))));
    if(!indices.length){draw(allWeek,'evi');detail.querySelector('table')?.focus({preventScroll:true});}
   }});
  }
  panels.forEach((panel,p)=>{
   const quantityFields=['input','output'],quantity=p===0?quantityFields.map((field,i)=>({
    type:'bar',label:i===0?'In Qty':'Out Qty',yAxisID:'qty',order:2,maxBarThickness:30,
    categoryPercentage:0.65,barPercentage:0.88,backgroundColor:i===0?'#8bbaddaa':'#73c5b6aa',
    data:ww.map((w,x)=>({x,y:w.flows.assy[field]}))
   })):[];
   const stageFor=j=>panel.stages[j]?.[0]||(j<panel.stages.length+quantity.length?'assy':null);
   const chart=new Chart(box.querySelectorAll('canvas')[p],{
    type:'line',
    data:{labels:ww.map(w=>w.start+' ~ '+w.end),datasets:panel.stages.map(([k,label],i)=>({label,yAxisID:'y',showYieldValue:['evi','assy'].includes(k),data:ww.map((w,index)=>({x:index+(p===0?(i-1)*0.22:0),y:w.rates[k]})),borderColor:panel.colors[i],backgroundColor:panel.colors[i],tension:0,spanGaps:true,pointRadius:4,pointHoverRadius:6,borderWidth:2,fill:false})).concat(quantity,yieldReferences(ww.length).map(set=>({...set,yAxisID:'y'})))},
    plugins:[referenceLines,yieldNumbers(fmt)],
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'},tooltip:{callbacks:{afterLabel:ctx=>{
     if(ctx.dataset.referenceValue!==undefined)return '';
     const f=ww[ctx.dataIndex].flows[stageFor(ctx.datasetIndex)];
     return ['In: '+fmt(f.input),'Out: '+fmt(f.output),f.count+' Lot'+(f.missing?' · 수량 미기재 '+f.missing+' Lot 제외':'')];
    },title:items=>items.length?ww[items[0].dataIndex].start+' ~ '+ww[items[0].dataIndex].end:''}}},scales:{...(quantity.length?{qty:{position:'right',beginAtZero:true,title:{display:true,text:'Qty'},grid:{drawOnChartArea:false}}}:{}),y:yieldAxis(ww.flatMap(w=>panel.stages.map(([k])=>w.rates[k])),$('minScale').value),x:{type:'linear',min:-0.5,max:ww.length-0.5,afterBuildTicks:scale=>{scale.ticks=ww.map((_,value)=>({value}));},ticks:{autoSkip:true,maxRotation:0,callback:value=>ww[value]?[ww[value].start,'~ '+ww[value].end]:''}}}}
   });
   charts.push(chart);
   controls.push(pickChart(chart,keys=>{
    controls.forEach((control,i)=>{if(i!==p)control.selectWhere(()=>false);});
    if(!keys.length){draw(allWeek,'evi');return;}
    const selectedWeeks=[...new Set(keys.map(([i])=>ww[i]))].sort((a,b)=>a.start.localeCompare(b.start));
    const stage=stageFor(keys[0][1]),rows=[...new Set(selectedWeeks.flatMap(w=>w.rows))];
    draw({...selectedWeeks[0],end:selectedWeeks.at(-1).end,rows,flows:{[stage]:{count:selectedWeeks.reduce((n,w)=>n+w.flows[stage].count,0)}}},stage);
   },{dragSelection:true,isSelectable:(i,j)=>j<panel.stages.length?Number.isFinite(ww[i].rates[stageFor(j)]):j<panel.stages.length+quantity.length&&Number.isFinite(ww[i].flows.assy[quantityFields[j-panel.stages.length]])}));
  });
  detail.resetLots=()=>{controls.forEach(control=>control.selectWhere(()=>false));draw(allWeek,'evi');};
  resets.push(detail.resetLots);draw(allWeek,'evi');
 }
 if(!groups.size)$('charts').textContent='조회 기간에 해당하는 데이터가 없습니다.';
 reportList();lot();quarterUI.render();aoqUI.render();
}
function lot(){
 const q=C.norm($('lot').value),host=$('lotResult');
 if(!q){host.textContent='Lot No를 입력하고 조회하세요.';return;}
 const daily=dailyLotMatches(dailyData,q);
 const rr=data.filter(r=>C.norm(r.lot)===q);
 const weekly=rr.length?table(['NOTE Date','PART No','PK','LEAD','Lot','INV.Q','ACT.Q','C/V.Q',...C.stages.flatMap(s=>[s[1],s[1].replace(' %',' Qty')])],rr.map(r=>[r.date,r.device,r.pk,r.lead,r.lot,r.invQty,r.actQty,r.cvQty,...C.stages.flatMap(([k])=>[r.rates[k],r.qty[k]])])):'해당 Lot 기록이 없습니다.';
 lotDailyUI?.destroy();
 host.innerHTML='<h3>Weekly Trend</h3>'+dailyLotTable(daily,table,true)+'<h3>Weekly_CUST</h3>'+weekly+vmUI.result(q);
 if(daily.length){
  const trend=document.createElement('div');host.prepend(trend);
  lotDailyUI=makeDailyPanel(trend,{lots:()=>daily,table,fmt,from:'',to:''},{lotView:true});
  lotDailyUI.render();
 }
 const eq=document.createElement('section');eq.className='card';host.append(eq);showEquipment(eq,'MNT',[q]);
}
async function save(incoming){const db=await connection();for(let i=0;i<incoming.length;i+=300){const b=writeBatch(db);for(const r of incoming.slice(i,i+300))b.set(doc(db,dailyCollection,await hash(r.id)),r);await b.commit();}}
async function ingestDaily(file){
 if(dailyBusy)throw Error('MNT Daily Yield 가져오기 중입니다.');
 dailyBusy=true;
 try{
  const workbook=XLSX.read(await file.arrayBuffer(),{type:'array'});
  const incoming=parseDaily(workbook,XLSX,file.name);
  if(!incoming.length)throw Error('유효한 MNT Daily Yield Lot이 없습니다.');
  await save(incoming);
  dailyData=mergeDaily(dailyData,incoming);
  dailyUI.render();quarterUI.render();lot();
  $('status').textContent=file.name+' · '+incoming.length+'개 Lot Firestore 저장 완료';
 }catch(error){
  $('status').textContent='MNT Daily Yield 저장 실패 · '+error.message;
  throw error;
 }finally{dailyBusy=false;}
}
async function importReport(file,item){const bytes=await file.arrayBuffer();const stable=new File([bytes],file.name,{type:file.type});if(dailyFilename.test(file.name))await ingestDaily(stable);else if(aoqFileDate(file.name))await aoqUI.ingest(stable,item);else await ingest(stable);try{await Archive.keep({name:file.name,type:file.type,buffer:bytes});await reportList();}catch(e){$('reportStatus').textContent='집계 저장 완료 · 원본 보관 실패: '+e.message;}}
async function ingest(file){if(/^MNT_YLD_RPT_/i.test(file.name))return vmUI.ingest(file);if(busy)throw Error('가져오기 중입니다.');busy=true;try{const wb=XLSX.read(await file.arrayBuffer(),{type:'array',raw:true}),result=[];let skipped=0;for(const name of wb.SheetNames){try{const parsed=C.parse(XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,defval:'',raw:true}),file.name);result.push(...parsed.rows);skipped+=parsed.skipped;}catch(e){if(wb.SheetNames.length===1)throw e;}}if(!result.length)throw Error('MNT Yield 데이터가 없습니다.');const remote=(await cloudRows(dailyCollection)).filter(r=>r.reportType!==dailyType),next=C.merge(remote,data,result),ids=new Set(result.map(r=>r.id));await save(next.filter(r=>ids.has(r.id)));data=next;await cacheWeekly();render();$('status').textContent=file.name+' · '+result.length+'행 Firestore 저장 완료'+(skipped?' · NOTE 날짜 없는 '+skipped+'행 제외':'');}catch(e){$('status').textContent='가져오기 실패: '+e.message;throw e;}finally{busy=false;}}
async function reload(){if(busy)return;busy=true;try{const remote=await cloudRows(dailyCollection);dailyData=mergeDaily(dailyData,remote.filter(r=>r.reportType===dailyType));dailyUI.render();data=C.merge(data,remote.filter(r=>r.reportType!==dailyType));await cacheWeekly();render();$('status').textContent=data.length+'개 저장 기록';}catch(e){$('status').textContent='Local 이력 표시 · Firestore 조회 실패: '+e.message;}finally{busy=false;}}
document.querySelector('.upload-button').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('files').click();}};
$('files').onchange=async e=>{for(const f of e.target.files)try{await importReport(f);}catch{}e.target.value='';};$('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=async e=>{e.preventDefault();for(const f of e.dataTransfer.files)try{await importReport(f);}catch{}};$('reload').onclick=()=>{reload();vmUI.load(true);aoqUI.load();};for(const id of ['from','to','device','trendGroup','minScale'])$(id).onchange=render;$('find').onclick=lot;$('lot').onkeydown=e=>{if(e.key==='Enter')lot();};function tab(mode){
 const tabs={daily:['dailyPanel','dailyTab'],dailyWeekly:['dailyPanel','dailyWeeklyTab'],weekly:['weekly','weeklyTab'],lot:['lotPanel','lotTab'],vm:['vmPanel','vmTab'],quarter:['quarterPanel','quarterTab'],aoq:['aoqPanel','aoqTab']};
 for(const [key,[panel,button]] of Object.entries(tabs)){
  $(panel).hidden=panel==="dailyPanel"?!["daily","dailyWeekly"].includes(mode):mode!==key;
  $(button).classList.toggle('active',mode===key);
 }
 if(mode==='daily'||mode==='dailyWeekly')dailyUI.show(mode==='daily'?'daily':'weekly'); if(mode==='weekly')requestAnimationFrame(()=>charts.forEach(c=>c.resize()));
 if(mode==='vm')vmUI.show();
 if(mode==='quarter')quarterUI.show();
 if(mode==='aoq')aoqUI.show();
}
$('weeklyTab').onclick=()=>tab('weekly');$('lotTab').onclick=()=>tab('lot');const query=new URLSearchParams(location.search).get('qaLot');if(query){$('lot').value=query;tab('lot');}render();if(!query)tab('daily');reload();QAAutoMail.startMany([{group:'mclist',label:'장비 이력',ready:()=>!busy,importer:async file=>{await ingestEquipment(file);lot();}},{group:'mntyield',label:'Weekly_CUST',ready:()=>!busy,importer:importReport},{group:'mntvm',label:'VM_CUST',ready:vmUI.ready,importer:importReport},{group:'mntaoq',label:'MNT AOQ',ready:aoqUI.ready,importer:importReport}],{label:'MNT Yield 자동 가져오기'});

$('dailyTab').onclick=()=>tab('daily');
$('dailyWeeklyTab').onclick=()=>tab('dailyWeekly');

$('vmTab').onclick=()=>tab('vm');
$('quarterTab').onclick=()=>tab('quarter');
$('aoqTab').onclick=()=>tab('aoq');

function showWeeklyLots(w,stage,target){
 const title=$('trendGroup').value==='ld'?'LD '+w.lead:w.device+' · PK '+w.pk+' · LEAD '+w.lead;
 const label=C.stages.find(([k])=>k===stage)[1],flow=w.flows[stage];
 const rr=[...w.rows].sort((a,b)=>b.date.localeCompare(a.date)||a.lot.localeCompare(b.lot));
 target.innerHTML='<h2>'+esc(title+' · '+label)+'</h2><p>'+esc(w.start+' ~ '+w.end)+' · '+rr.length+' Lot · 집계 '+flow.count+' Lot</p>'+table(['NOTE Date','Lot','PART No / PK / LEAD','집계','In Qty','Out Qty',...C.stages.map(s=>s[1])],rr.map(r=>{const [i,o]=C.stageFlows(r)[stage],included=Number.isFinite(i)&&i>0&&Number.isFinite(o)&&o>=0;return [r.date,r.lot,[r.device,r.pk,C.leadLabel(r.lead)].join(' · '),included?'포함':'수량 미기재 제외',i,o,...C.stages.map(([k])=>r.rates[k])];}));
 return rr;
}
async function reportList(){
 try{const stored=await Archive.list(),names=[...new Set([...stored,...data.concat(dailyData).map(r=>r.file).filter(Boolean)])].sort().reverse(),previous=$('reportFile').value;
 $('reportFile').replaceChildren(...names.map(name=>{const option=document.createElement('option');option.value=name;option.textContent=name+(stored.includes(name)?'':' · 원본 미보관');return option;}));if(names.includes(previous))$('reportFile').value=previous;
 $('downloadReport').disabled=!names.length;
 }catch(e){$('reportStatus').textContent='원본 이력 조회 실패: '+e.message;}
}
$('downloadReport').onclick=async()=>{try{const f=await Archive.get($('reportFile').value);if(!f?.buffer){$('reportStatus').textContent='이전 버전에서 원본을 보관하지 않은 파일입니다. 해당 보고서를 다시 첨부하면 원본 다운로드가 가능합니다.';return;}Archive.download(f.name,f.buffer,f.type);$('reportStatus').textContent='원본 다운로드: '+f.name;}catch(e){$('reportStatus').textContent='다운로드 실패: '+e.message;}};
