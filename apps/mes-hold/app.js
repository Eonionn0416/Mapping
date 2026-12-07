import {pickChart,pickTable} from '../../shared/trend-selection.js?v=202612-hold';
import {publish,history} from '../../shared/report-history.js';
import {episodes,balances,remaining,age,dateOf} from './core.js?v=20261207-release-comment';
const $=s=>document.querySelector(s),collection='qaMesHoldEvents',today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});
let all=[],chart,customerChart,paretoChart;
const showApl=$('#showApl');

function visibleRows(){
 return showApl.checked?all:all.filter(row=>row.customer.trim().toUpperCase()!=='APL');
}
const operationNames = new Map([
  ['S01', 'DIE BANK'],
  ['N11', 'ASSY INTRANSIT'],
  ['2', 'WAFER INCOMING'],
  ['14', 'LAMINATION (BG TAPING)'],
  ['3', 'BACK GRINDING'],
  ['8', 'LASER GROOVING'],
  ['10', 'DICING SAW'],
  ['20', '2ND OPT INSPECTION'],
  ['438', 'STAND ALONE UV'],
  ['441', 'CHIP ATTACH 1'],
  ['451', 'DEFLUX AFTER C/A'],
  ['67', 'PREBAKE BEFORE UF'],
  ['94', 'PLASMA BEFORE UF'],
  ['95', 'UNDERFILL'],
  ['96', 'UNDERFILL CURE'],
  ['60', '3RD OPT INSPECTION'],
  ['66', 'AUTO MAP'],
  ['87', 'PLASMA BEFORE MOLD'],
  ['100', 'MOLDING'],
  ['105', 'POST MOLD CURE'],
  ['203', 'LASER MARKING'],
  ['495', 'PRE CLEANING BEFORE SBM(CUOSP)'],
  ['500', 'SOLDER BALL MOUNT'],
  ['510', 'SINGULATION'],
  ['512', 'ICOS INSPECTION'],
  ['290', 'EXTERNAL VISUAL INSPECTION'],
  ['S31', 'S31'],
]);

function operationLabel(operation) {
  const code = String(operation ?? '').trim();
  const lookupCode = code.toUpperCase().replace(/^0+(?=\d+$)/, '');
  const name = operationNames.get(lookupCode);
  return name && name !== lookupCode ? `${code} · ${name}` : code;
}

function table(host,headers,rows,styles=[],selection){
 const t=document.createElement('table'),h=t.createTHead().insertRow();
 for(const label of headers){const th=document.createElement('th');th.textContent=label;h.append(th)}
 const b=t.createTBody();rows.forEach((values,i)=>{const tr=b.insertRow();tr.className=styles[i]||'';for(const v of values)tr.insertCell().textContent=typeof v==='number'?v.toLocaleString():v||'—'});
 host.replaceChildren(t);pickTable(t,selection);if(!rows.length)host.append('해당 Lot 없음');
}
function detail(host,rows,date,release=false){
 table(host,['Customer','Lot','Device','공정','Hold date',...(release?['Release date']:[]),'경과일','Unit Qty','Hold 사유'],rows.map(r=>[r.customer,r.lot,r.device,operationLabel(r.operation),dateOf(r.start),...(release?[dateOf(r.end)]:[]),age(r,release?dateOf(r.end):date),r.qty,r.reason||r.code]),rows.map(r=>age(r,date)>30?'aged':''));
 for(const cell of host.querySelectorAll('tbody td:last-child')){const reason=document.createElement('span');reason.textContent=cell.textContent;reason.title=reason.textContent;cell.replaceChildren(reason);}
}
function dailySeries(daily,customers){
 const colors=['#1677bf','#087d64','#b45b21','#a02e66','#5564b2','#007d91','#926617',
  '#537731','#ae3d39','#496875','#8561a5','#547ebf','#247a7b','#b04b82'];
 const palette=new Map(customers.map((name,index)=>[name,colors[index%colors.length]]));
 const byCustomer=new Map(),openingByDay=new Map();
 for(const [date,name,opening,holds,,releases] of daily.summaryRows){
  if(!byCustomer.has(name))byCustomer.set(name,new Map());
  byCustomer.get(name).set(date,{holds,releases});
  openingByDay.set(date,(openingByDay.get(date)||0)+opening);
 }
 const legend=$('#dailyCustomers');
 legend.replaceChildren();
 const sets=[];
 for(const [name,color] of palette){
  const dates=byCustomer.get(name);
  if(!dates)continue;
  const swatch=document.createElement('i'),item=document.createElement('span');
  swatch.style.backgroundColor=color;
  item.append(swatch,document.createTextNode(name));
  legend.append(item);
  for(const [key,label,fill] of [['holds','신규 Hold',color],['releases','당일 Release',color+'85']]){
   sets.push({label:name+' · '+label,customer:name,key,stack:key,backgroundColor:fill,
    data:daily.days.map(({day})=>dates.get(day)?.[key]??0)});
  }
 }
 const monthly=daily.days.map((row,index)=>{
  const next=daily.days[index+1];
  return !next||row.day.slice(0,7)!==next.day.slice(0,7)?row.closing:null;
 });
 sets.push({label:'Monthly Non released',key:'closing',stack:'closing',type:'line',borderColor:'#7743a6',
  backgroundColor:'#7743a6',order:-1,spanGaps:true,pointRadius:4,data:monthly});
 for(const [key,label,color,pointStyle] of [['holds','Hold rate','#174e8a','circle'],['releases','Release rate','#056642','triangle']]){
  const data=daily.days.map(row=>{
   const workload=(openingByDay.get(row.day)||0)+row.holds;
   return workload?100*row[key]/workload:null;
  });
  sets.push({label,key,isRate:true,type:'line',yAxisID:'rate',showLine:false,order:-2,
   borderColor:color,backgroundColor:color,pointStyle,pointRadius:4,data});
 }
 return sets;
}
function holdReason(row){
 const original=(row.reason||row.code||'').trim();
 const actual=/\bAct(?:ual)?\s+Yield\s*[:=]\s*(\d+(?:\.\d+)?)\s*%?/i;
 const actualYield=original.match(actual)?.[1]??'';
 const reason=original.replace(actual,'').replace(/^\s*[,;:]\s*/,'').trim();
 const tags=[
  ['MRB',/\bMRB\b/i],
  ['Engr VF',/\b(?:Eng[’']?r\.?|Engineer(?:ing)?|Eng\.)\s*(?:V\.?\s*F|Ver(?:ify|ified|ification)?)\b/i],
  ['Low Yield',/\blow[\s_-]+yield\b/i],
  ['TI Outlier',/\bTI\s*outlier\b/i]
 ].filter(([,pattern])=>pattern.test(reason)).map(([label])=>label);
 const label=tags[0]||reason||(actualYield?'Act Yield · 사유 미기록':'사유 미기록');
 const release=(row.releaseComment||'').trim();
 const parts=release.split(/\[\s*(Category|xRB\s*No\.?)\s*\]\s*:/gi);
 const fields=new Map();
 for(let i=1;i<parts.length;i+=2){
  fields.set(parts[i].toLowerCase().replace(/[.\s]/g,''),parts[i+1].trim());
 }
 return {label,reason,actualYield,tags,procedure:parts[0].trim(),category:fields.get('category'),xrb:fields.get('xrbno')};
}
function monthlyHoldReasons(rows,month,customer){
 const reasons=new Map();
 for(const row of rows){
  if(!dateOf(row.start).startsWith(month)||(customer&&row.customer!==customer))continue;
  const details=holdReason(row);
  const key=details.label.replace(/\s+/g,' ').toLowerCase();
  const entry=reasons.get(key)||{key,label:details.label,count:0,rows:[]};
  entry.rows.push({...details,row});
  entry.count=entry.rows.length;
  reasons.set(key,entry);
 }
 return [...reasons.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
}
function renderMonthlyPareto(rows){
 const month=$('#holdParetoMonth'),customer=$('#holdParetoCustomer');
 const reason=$('#holdParetoReason'),details=$('#holdParetoDetails'),detailTable=$('#holdParetoDetailTable');
 const months=[...new Set(rows.map(row=>dateOf(row.start).slice(0,7)))].sort().reverse();
 const customers=[...new Set(rows.map(row=>row.customer))].sort();
 const lastMonth=month.value,lastCustomer=customer.value;
 month.replaceChildren(...months.map(value=>new Option(value,value)));
 month.value=months.includes(lastMonth)?lastMonth:months[0]||'';
 customer.replaceChildren(new Option('전체 고객',''),...customers.map(value=>new Option(value,value)));
 customer.value=customers.includes(lastCustomer)?lastCustomer:$('#customers').value;
 function drawPareto(){
  paretoChart?.destroy();
  paretoChart=null;
  const reasons=monthlyHoldReasons(rows,month.value,customer.value);
  const area=$('#holdParetoArea'),status=$('#holdParetoStatus');
  area.hidden=!reasons.length;
  details.hidden=!reasons.length;
  if(!reasons.length){status.textContent='선택한 월과 고객의 Hold 이력이 없습니다.';return;}
  const prior=reason.value;
  reason.replaceChildren(new Option('전체 사유',''),...reasons.map(entry=>new Option(entry.label,entry.key)));
  reason.value=reasons.some(entry=>entry.key===prior)?prior:'';
  function drawDetails(){
   const entries=reasons.filter(entry=>!reason.value||entry.key===reason.value).flatMap(entry=>entry.rows)
    .sort((a,b)=>b.row.start.localeCompare(a.row.start));
   table(detailTable,['Customer','Lot','공정','Hold date','Act Yield %','Hold 분류','Hold 사유','Release date','Release 처리 내용','Category','xRB No.'],
    entries.map(({row,actualYield,label,tags,reason:holdText,procedure,category,xrb})=>[
     row.customer,row.lot,operationLabel(row.operation),dateOf(row.start),actualYield,tags.join(' · ')||label,holdText,
     row.end?dateOf(row.end):'',procedure,category,xrb
    ]));
  }
  reason.onchange=drawDetails;
  if(details.open)drawDetails();
  details.ontoggle=()=>{if(details.open)drawDetails();};
  const total=reasons.reduce((sum,row)=>sum+row.count,0);
  status.textContent='Hold '+total.toLocaleString()+'건';
  const labels=reasons.map(row=>row.label);
  let cumulative=0;
  $('#holdParetoPlot').style.height=Math.max(280,reasons.length*28+80)+'px';
  paretoChart=new Chart($('#holdParetoChart'),{
   type:'bar',data:{labels,datasets:[
    {label:'Hold 건수',data:reasons.map(row=>row.count),backgroundColor:'#1677bf',order:1},
    {label:'누적 비율',type:'line',xAxisID:'share',data:reasons.map(row=>100*(cumulative+=row.count)/total),
     borderColor:'#087d64',backgroundColor:'#087d64',order:0}
   ]},
   options:{
    indexAxis:'y',maintainAspectRatio:false,
    onClick:(event,hits)=>{
     if(!hits[0])return;
     reason.value=reasons[hits[0].index].key;
     if(details.open)drawDetails();else details.open=true;
    },
    plugins:{tooltip:{callbacks:{label:ctx=>ctx.dataset.xAxisID==='share'?
     '누적 비율 · '+ctx.raw.toFixed(1)+'%':'Hold · '+ctx.raw+'건'}}},
    scales:{
     x:{beginAtZero:true,ticks:{precision:0},title:{display:true,text:'Hold 건수'}},
     share:{axis:'x',position:'top',min:0,max:100,grid:{drawOnChartArea:false},ticks:{callback:v=>v+'%'}},
     y:{ticks:{autoSkip:false,callback(value){const label=this.getLabelForValue(value);return label.length>42?label.slice(0,41)+'…':label;}}}
    }
   }
  });
 }
 month.onchange=customer.onchange=drawPareto;
 drawPareto();
}
function render(){
 const customer=$('#customers').value,rows=visibleRows().filter(r=>!customer||customer===r.customer),now=today();
 const daily=balances(rows,now);
 renderMonthlyPareto(rows);
 const days=daily.days.map(row=>row.day);
 const sets=dailySeries(daily,[...new Set(all.map(row=>row.customer))].sort());
 const matchesDaily=(row,[index,series])=>{
  const date=days[index],{customer,key}=sets[series];
  if(customer&&row.customer!==customer)return false;
  if(key==='holds')return dateOf(row.start)===date;
  if(key==='releases')return row.end&&dateOf(row.end)===date;
  return dateOf(row.start)<=date&&(!row.end||dateOf(row.end)>date);
 };
 table($('#summary'),['날짜','Customer','전일 이월 Lot','신규 Hold Lot','Hold Unit','당일 Release Lot','Release Unit','마감 미해제 Lot','미해제 Unit'],daily.summaryRows);
 const active=remaining(rows,now);detail($('#aged'),active.filter(r=>age(r,now)>30),now);
 let selected=[],pickedCustomers=new Set(),dailyControl,customerControl;
 function show(){
  const dates=selected.length?[...new Set(selected.map(([index])=>days[index]))].sort():[now];
  const released=rows.filter(r=>r.end&&dateOf(r.end)<=now&&(dates.includes(dateOf(r.end))||dates.includes(dateOf(r.start))));
  const dayLabel=stamp=>dateOf(stamp).slice(5).split('-').map(Number).join('/');
  const matched=new Set(pickedCustomers.size?active.filter(row=>pickedCustomers.has(row.customer)):rows.filter(row=>selected.some(key=>matchesDaily(row,key))));
  const entries=[
   ...active.map(row=>({row,status:dayLabel(row.start)+' Holded',style:'current'})),
   ...[...new Set([...released,...[...matched].filter(row=>!active.includes(row)&&row.end&&dateOf(row.end)<=now)])]
    .map(row=>({row,status:dayLabel(row.end)+' Released',style:'released'}))
  ];
  // Stable partition keeps the original order within both groups. Rebuilding
  // entries without a chart selection restores the original row order.
  if(matched.size)entries.sort((a,b)=>Number(matched.has(b.row))-Number(matched.has(a.row)));
  $('#detailTitle').textContent='Hold Lot List · '+dates.join(', ');
  const host=$('#detail');
  table(host,['Customer','Lot','Device','공정','Hold date','Release date','경과일','Unit Qty','Hold 사유 & Release Comment','Status'],
   entries.map(({row:r,status})=>[r.customer,r.lot,r.device,operationLabel(r.operation),dateOf(r.start),r.end?dateOf(r.end):'',age(r,r.end&&dateOf(r.end)<=now?dateOf(r.end):now),r.qty,r.reason||r.code,status]),
   entries.map(({row,style})=>'hold-'+style+(matched.has(row)?' chart-selected':'')),{onSelect:indices=>{
    const picked=indices.map(index=>entries[index].row);
    if(!indices.length){
     selected=[];pickedCustomers.clear();paintCharts([]);show();
     host.querySelector('table')?.focus({preventScroll:true});return;
    }
    paintCharts(picked);

   }});
  if(matched.size)host.scrollTop=0;
  host.querySelectorAll('tbody td:nth-last-child(2)').forEach((cell,index)=>{
   const reason=document.createElement('span');
   const label=document.createElement('strong');
   label.textContent=cell.textContent;
   reason.title=label.textContent;
   reason.append(label);
   cell.replaceChildren(reason);

   const {row,style}=entries[index];
   if(style==='released'&&row.releaseComment){
    const comment=document.createElement('div');
    comment.className='release-comment';
    comment.textContent=row.releaseComment;
    cell.append(comment);
   }
  });
 }
 chart?.destroy();customerChart?.destroy();
 chart=new Chart($('#dailyChart'),{type:'bar',data:{labels:days,datasets:sets},options:{
  maintainAspectRatio:false,
  plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>ctx.dataset.isRate?
   ctx.dataset.label+' · '+ctx.raw.toFixed(1)+'%':ctx.dataset.label+' · '+ctx.raw+' Lot'}}},
  scales:{
   x:{stacked:true},
   y:{stacked:true,beginAtZero:true,title:{display:true,text:'Lot 수'},ticks:{precision:0}},
   rate:{position:'right',min:0,max:100,grid:{drawOnChartArea:false},ticks:{callback:value=>value+'%'}}
  }
 }});
 const counts=new Map();
 for(const row of active)counts.set(row.customer,(counts.get(row.customer)||0)+1);
 const ranked=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
 let cumulative=0;
 customerChart=new Chart($('#customerChart'),{type:'bar',data:{
  labels:ranked.map(([name])=>name),
  datasets:[
   {label:'현재 Hold Lot',data:ranked.map(([,n])=>n),backgroundColor:'#1677bf',order:1},
   {type:'line',label:'누적 비율 %',data:ranked.map(([,n])=>100*(cumulative+=n)/active.length),borderColor:'#09877e',order:0,yAxisID:'share'}
  ]
 },options:{maintainAspectRatio:false,plugins:{tooltip:{callbacks:{label:ctx=>ctx.datasetIndex===0?ctx.raw+' Lot · 전체의 '+(ctx.raw/active.length*100).toFixed(1)+'%':'누적 '+ctx.raw.toFixed(1)+'%'}}},scales:{y:{beginAtZero:true,ticks:{precision:0}},share:{position:'right',min:0,max:100,ticks:{callback:v=>v+'%'},grid:{drawOnChartArea:false}}}}});
 function paintCharts(picked,skip){
  if(skip!=='daily'){
   const events=new Set();
   for(const row of picked){
    events.add(JSON.stringify([row.customer,'holds',dateOf(row.start)]));
    if(row.end)events.add(JSON.stringify([row.customer,'releases',dateOf(row.end)]));
   }
   dailyControl.selectWhere((i,j)=>events.has(JSON.stringify([sets[j].customer,sets[j].key,days[i]])));
  }
  if(skip!=='customer'){
   const activePicked=new Set(picked.filter(r=>!r.end||dateOf(r.end)>now).map(r=>r.customer));
   customerControl.selectWhere((i,j)=>j===0&&activePicked.has(ranked[i][0]));
  }
 }
 dailyControl=pickChart(chart,keys=>{
  selected=keys;pickedCustomers.clear();
  const picked=rows.filter(row=>keys.some(key=>matchesDaily(row,key)));
  paintCharts(picked,'daily');show();
 },{dragSelection:true,isSelectable:(i,j)=>sets[j].data[i]!=null&&(sets[j].key==='closing'||sets[j].data[i]>0)});
 customerControl=pickChart(customerChart,keys=>{
  selected=[];pickedCustomers=new Set(keys.map(([i])=>ranked[i][0]));
  paintCharts(active.filter(r=>pickedCustomers.has(r.customer)),'customer');show();
 },{dragSelection:true});
 show();
}
function refreshView(){
 const visible=visibleRows(), customers=[...new Set(visible.map(row=>row.customer))].sort();
 const select=$('#customers'), last=select.value;
 select.replaceChildren(new Option('전체 고객',''),...customers.map(customer=>new Option(customer,customer)));
 select.value=customers.includes(last)?last:'';
 render();
 $('#status').textContent=visible.length+'건의 Hold 이력';
}
function update(events){
 all=episodes(events);
 refreshView();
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
$('#customers').onchange=render;
showApl.onchange=refreshView;
$('#reload').onclick=()=>refresh().catch(e=>$('#status').textContent=e.message);
let pending;QAAutoMail.start('meshold',()=>true,async f=>{const r=JSON.parse((await f.text()).replace(/^\uFEFF/,''));if(!r.lot||!r.customer||!/^\d{14}$/.test(r.start)||!['release','hold'].includes(r.kind))throw Error('메일 형식 확인 필요');await cacheReady;await publish(collection,eventKey(r),r);events.set(eventKey(r),r);clearTimeout(pending);pending=setTimeout(()=>{update([...events.values()]);cacheEvents()},400)},{label:'Hold / Release 메일 가져오기'});
refresh().catch(e=>$('#status').textContent=e.message);
