import {pickChart,pickTable} from '../../shared/trend-selection.js?v=202612-hold';
import {publish,history} from '../../shared/report-history.js';
import {episodes,balances,remaining,age,dateOf} from './core.js';
const $=s=>document.querySelector(s),collection='qaMesHoldEvents',today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});
let all=[],chart,selected=null;
function table(host,headers,rows,styles=[],selection){
 const t=document.createElement('table'),h=t.createTHead().insertRow();
 for(const label of headers){const th=document.createElement('th');th.textContent=label;h.append(th)}
 const b=t.createTBody();rows.forEach((values,i)=>{const tr=b.insertRow();tr.className=styles[i]||'';for(const v of values)tr.insertCell().textContent=typeof v==='number'?v.toLocaleString():v||'—'});
 host.replaceChildren(t);pickTable(t,selection);if(!rows.length)host.append('해당 Lot 없음');
}
function detail(host,rows,date,release=false){
 table(host,['Customer','Lot','Device','공정','Hold date',...(release?['Release date']:[]),'경과일','Unit Qty','Hold 사유'],rows.map(r=>[r.customer,r.lot,r.device,r.operation,dateOf(r.start),...(release?[dateOf(r.end)]:[]),age(r,release?dateOf(r.end):date),r.qty,r.reason||r.code]),rows.map(r=>age(r,date)>30?'aged':''));
 for(const cell of host.querySelectorAll('tbody td:last-child')){const reason=document.createElement('span');reason.textContent=cell.textContent;reason.title=reason.textContent;cell.replaceChildren(reason);}
}
function render(){
 const customer=$('#customers').value,rows=all.filter(r=>!customer||customer===r.customer),now=today();
 const daily=balances(rows,now);
 table($('#summary'),['날짜','Customer','전일 이월 Lot','신규 Hold Lot','Hold Unit','당일 Release Lot','Release Unit','마감 미해제 Lot','미해제 Unit'],daily.summaryRows);
 const active=remaining(rows,now);detail($('#aged'),active.filter(r=>age(r,now)>30),now);
 let highlighted=new Set();
 function show(){
  const dates=selected||[now];
  const released=rows.filter(r=>r.end&&dateOf(r.end)<=now&&(dates.includes(dateOf(r.end))||dates.includes(dateOf(r.start))));
  const entries=[
   ...active.filter(r=>dateOf(r.start)!==now).map(row=>({row,status:'Current Hold',style:'current'})),
   ...active.filter(r=>dateOf(r.start)===now).map(row=>({row,status:'Today Hold',style:'today'})),
   ...released.map(row=>({row,status:'Released',style:'released'}))
  ];
  $('#detailTitle').textContent='Hold Lot List · '+dates.join(', ');
  const host=$('#detail');
  table(host,['Customer','Lot','Device','공정','Hold date','Release date','경과일','Unit Qty','Hold 사유','Status'],
   entries.map(({row:r,status})=>[r.customer,r.lot,r.device,r.operation,dateOf(r.start),r.end?dateOf(r.end):'',age(r,status==='Released'?dateOf(r.end):now),r.qty,r.reason||r.code,status]),
   entries.map(({style})=>'hold-'+style),{onSelect:indices=>{
    highlighted=new Set(indices.map(index=>{
     const {row,status}=entries[index],released=status==='Released';
     return (released?1:0)+':'+days.indexOf(dateOf(released?row.end:row.start));
    }));
    chart.draw();
   }});
  for(const cell of host.querySelectorAll('tbody td:nth-last-child(2)')){
   const reason=document.createElement('span');reason.textContent=cell.textContent;reason.title=reason.textContent;cell.replaceChildren(reason);
  }
 }
 chart?.destroy();
 const days=daily.days.map(row=>row.day);
 const sets=[
  {label:'신규 Hold',key:'holds',backgroundColor:'#1677bf'},
  {label:'당일 Release',key:'releases',backgroundColor:'#0eaaa7'},
  {label:'마감 미해제',key:'closing',type:'line',borderColor:'#7743a6',backgroundColor:'#7743a6',order:-1}
 ].map(series=>({...series,data:daily.days.map(day=>day[series.key])}));
 const outline={id:'holdLotOutline',afterDatasetsDraw(c){
  c.ctx.save();c.ctx.strokeStyle='#102e49';c.ctx.lineWidth=3;
  for(const key of highlighted){
   const [series,index]=key.split(':').map(Number),bar=c.getDatasetMeta(series).data[index];
   if(!bar||!c.isDatasetVisible(series))continue;
   c.ctx.strokeRect(bar.x-bar.width/2,Math.min(bar.y,bar.base),bar.width,Math.abs(bar.base-bar.y));
  }
  c.ctx.restore();
 }};
 chart=new Chart($('canvas'),{type:'bar',plugins:[outline],data:{labels:days,datasets:sets},options:{maintainAspectRatio:false,scales:{y:{beginAtZero:true,title:{display:true,text:'Lot 수'},ticks:{precision:0}}}}});
 pickChart(chart,keys=>{
  selected=keys.length?[...new Set(keys.map(([i])=>days[i]))].sort():null;
  highlighted.clear();show();
 });
 show();
}
function update(events){
 all=episodes(events);const sel=$('#customers'),last=sel.value;sel.replaceChildren(new Option('전체 고객',''));for(const c of [...new Set(all.map(r=>r.customer))].sort())sel.add(new Option(c,c));sel.value=last;render();$('#status').textContent=all.length+'건의 Hold 이력';
}
let events=new Map();const eventKey=r=>JSON.stringify([r.customer,r.lot,r.start,r.kind]);
const cacheKey='snapshot:qaMesHoldEvents';
function cacheEvents(){return QAReportCache.write(cacheKey,[...events.values()]).catch(()=>{})}
const cacheReady=QAReportCache.read(cacheKey).then(saved=>{
 if(!Array.isArray(saved))return;
 for(const r of saved)events.set(eventKey(r),r);
 update([...events.values()]);
}).catch(()=>{});
async function refresh(){await cacheReady;const list=await history(collection);for(const r of list)events.set(eventKey(r),r);update([...events.values()]);await cacheEvents()} 
$('#customers').onchange=()=>{selected=null;render()};$('#reload').onclick=()=>refresh().catch(e=>$('#status').textContent=e.message);
let pending;QAAutoMail.start('meshold',()=>true,async f=>{const r=JSON.parse((await f.text()).replace(/^\uFEFF/,''));if(!r.lot||!r.customer||!/^\d{14}$/.test(r.start)||!['release','hold'].includes(r.kind))throw Error('메일 형식 확인 필요');await cacheReady;await publish(collection,eventKey(r),r);events.set(eventKey(r),r);clearTimeout(pending);pending=setTimeout(()=>{update([...events.values()]);cacheEvents()},400)},{label:'Hold / Release 메일 가져오기'});
refresh().catch(e=>$('#status').textContent=e.message);
