import {pickChart,pickTable} from '../../shared/trend-selection.js?v=20261215-hold-links';
import {publish,history} from '../../shared/report-history.js?v=20261231-recover';
import {episodes,balances,remaining,age,dateOf,lotTimeline} from './core.js?v=20261214-lot-history';
const $=s=>document.querySelector(s),collection='qaMesHoldEvents',today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});
const importWorker=window.parent!==window&&new URLSearchParams(location.search).has('qaImportWorker');
let all=[],chart,customerChart;
const paretoCharts=new Map();
const showApl=$('#showApl');
let historyQuery='',overviewDirty=true;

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
 host.replaceChildren(t);if(!rows.length)host.append('해당 Lot 없음');
 return pickTable(t,selection);
}
function renderLotHistory(){
 const host=$('#lotHistoryRows'),status=$('#lotHistoryStatus');
 host.replaceChildren();
 if(!historyQuery){status.textContent='Lot 번호를 입력해 주세요.';return;}
 const timeline=lotTimeline(all,historyQuery);
 if(!timeline.length){status.textContent='해당 Lot의 Hold 이력이 없습니다.';return;}
 status.textContent=historyQuery+' · '+timeline.length+'개 이벤트';
 const dateTime=stamp=>dateOf(stamp)+(stamp.length>=14?' '+stamp.slice(8,10)+':'+stamp.slice(10,12)+':'+stamp.slice(12,14):'');
 table(host,['발생 일시','상태','공정','Customer','Lot','Device','Unit Qty','Hold 사유 / Release Comment'],timeline.map(({row,stamp,status,comment})=>[
  dateTime(stamp),status,operationLabel(row.operation),row.customer,row.lot,row.device,row.qty,comment
 ]),timeline.map(event=>event.status==='Hold'?'hold-current':'hold-released'));
}
function showHistory(open){
 $('#holdOverview').hidden=open;
 $('#lotHistory').hidden=!open;
 $('#overviewTab').setAttribute('aria-current',String(!open));
 $('#historyTab').setAttribute('aria-current',String(open));
 if(open)renderLotHistory();
 else if(overviewDirty){render();overviewDirty=false;}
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
 sets.push({label:'Daily Non released',key:'closing',stack:'closing',type:'line',borderColor:'#7743a6',
  backgroundColor:'#7743a6',order:-1,pointRadius:3,data:daily.days.map(row=>row.closing)});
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
function monthlyReasons(rows,month,customer,isRelease){
 const reasons=new Map();
 for(const row of rows){
  const stamp=isRelease?row.end:row.start;
  if(!stamp||!dateOf(stamp).startsWith(month)||(customer&&row.customer!==customer))continue;
  const details=holdReason(row);
  const label=isRelease?(details.procedure||details.category||'사유 미기록'):details.label;
  const key=label.replace(/\s+/g,' ').toLowerCase();
  const entry=reasons.get(key)||{key,label,count:0,rows:[]};
  entry.rows.push({...details,row});
  entry.count=entry.rows.length;
  reasons.set(key,entry);
 }
 return [...reasons.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
}
function customerOrder(rows,now){
 const counts=new Map();
 for(const row of rows)if(!counts.has(row.customer))counts.set(row.customer,0);
 for(const row of remaining(rows,now))counts.set(row.customer,counts.get(row.customer)+1);
 return [...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a)||a.localeCompare(b));
}
function fourMonths(last){
 const [year,month]=last.split('-').map(Number);
 return [3,2,1,0].map(offset=>new Date(Date.UTC(year,month-1-offset,1)).toISOString().slice(0,7));
}
const lotKey=row=>JSON.stringify([row.customer.trim().toUpperCase(),row.lot.trim().replace(/\s+/g,' ').toUpperCase()]);
function firstHolds(rows){
 const starts=new Map();
 for(const row of rows){
  const key=lotKey(row),start=starts.get(key);
  if(!start||row.start<start)starts.set(key,row.start);
 }
 return starts;
}
function renderMonthlyPareto(rows,now,onSelect,kind){
 const element=part=>$('#'+kind+'Pareto'+part);
 const month=element('Month'),customer=element('Customer'),area=element('Area');
 const reason=element('Reason'),details=element('Details'),detailTable=element('DetailTable');
 const isRelease=kind==='release',eventName=isRelease?'Release':'Hold';
 const eventRows=isRelease?rows.filter(row=>row.end&&dateOf(row.end)<=now):rows;
 const stamp=row=>isRelease?row.end:row.start;
 const months=[...new Set([now.slice(0,7),...eventRows.map(row=>dateOf(stamp(row)).slice(0,7))])].sort().reverse();
 const customers=customerOrder(rows,now);
 const lastMonth=month.value,lastCustomer=customer.value;
 month.replaceChildren(...months.map(value=>new Option(value,value)));
 month.value=months.includes(lastMonth)?lastMonth:months[0];
 customer.replaceChildren(new Option('전체 고객',''),...customers.map(value=>new Option(value,value)));
 customer.value=customers.includes(lastCustomer)?lastCustomer:$('#customers').value;
 let picked=new Set(),views=[],entries=[];
 function drawDetails(){
  if(!details.open||details.hidden)return;
  const items=entries.filter(entry=>!reason.value||entry.key===reason.value).flatMap(entry=>entry.rows)
   .sort((a,b)=>Number(picked.has(lotKey(b.row)))-Number(picked.has(lotKey(a.row)))||stamp(b.row).localeCompare(stamp(a.row)));
  const control=table(detailTable,['Customer','Lot','공정','Hold date','Act Yield %','Hold 분류','Hold 사유','Release date','Release 처리 내용','Category','xRB No.'],
   items.map(({row,actualYield,label,tags,reason:holdText,procedure,category,xrb})=>[
    row.customer,row.lot,operationLabel(row.operation),dateOf(row.start),actualYield,tags.join(' · ')||label,holdText,
    row.end?dateOf(row.end):'',procedure,category,xrb
   ]),[],{onSelect:indices=>onSelect(indices.map(i=>items[i].row),detailTable)});
  control.selectWhere(i=>picked.has(lotKey(items[i].row)));
 }
 function synchronize(lots,skip){
  picked=lots;
  const linkedRows=entries.flatMap(entry=>entry.rows).filter(entry=>lots.has(lotKey(entry.row)));
  element('Status').textContent='막대: '+eventName+' 건수 · 선: 누적 비율'+(lots.size?' · 연결 '+linkedRows.length+'건':'');
  for(const {canvas,control,reasons} of views){
   if(canvas!==skip)control.selectWhere((i,j)=>j===0&&reasons[i].rows.some(entry=>lots.has(lotKey(entry.row))));
  }
  if(skip!==detailTable){
   if(linkedRows.length){
    if(reason.value&&!entries.some(entry=>entry.key===reason.value&&entry.rows.some(item=>lots.has(lotKey(item.row)))))reason.value='';
    details.open=true;
   }
   drawDetails();
  }
 }
 function drawParetos(){
  paretoCharts.get(kind)?.forEach(instance=>instance.destroy());
  const charts=[];
  paretoCharts.set(kind,charts);views=[];entries=[];
  area.replaceChildren();
  for(const value of fourMonths(month.value)){
   const reasons=monthlyReasons(eventRows,value,customer.value,isRelease);
   entries.push(...reasons);
   const card=document.createElement('section'),heading=document.createElement('h3');
   card.className='hold-pareto-month';heading.textContent=value;
   card.append(heading);area.append(card);
   if(!reasons.length){
    const empty=document.createElement('p');empty.textContent=eventName+' 이력 없음';card.append(empty);continue;
   }
   const total=reasons.reduce((sum,row)=>sum+row.count,0);
   const status=document.createElement('p');status.textContent=eventName+' '+total.toLocaleString()+'건';
   const frame=document.createElement('div'),plot=document.createElement('div'),canvas=document.createElement('canvas');
   frame.className='hold-pareto-scroll';plot.style.height=Math.max(230,reasons.length*29+65)+'px';
   canvas.setAttribute('aria-label',value+' '+eventName+' 사유 Pareto');
   plot.append(canvas);frame.append(plot);card.append(status,frame);
   let cumulative=0;
   const instance=new Chart(canvas,{
    type:'bar',data:{labels:reasons.map(row=>row.label),datasets:[
     {label:eventName+' 건수',data:reasons.map(row=>row.count),backgroundColor:isRelease?'#0c9285':'#1677bf',order:1},
     {label:'누적 비율',type:'line',xAxisID:'share',data:reasons.map(row=>100*(cumulative+=row.count)/total),
      borderColor:'#087d64',backgroundColor:'#087d64',order:0}
    ]},
    options:{
     indexAxis:'y',maintainAspectRatio:false,animation:false,
     plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>ctx.dataset.xAxisID==='share'?
      '누적 비율 · '+ctx.raw.toFixed(1)+'%':eventName+' · '+ctx.raw+'건'}}},
     scales:{
      x:{beginAtZero:true,ticks:{precision:0}},
      share:{axis:'x',position:'top',min:0,max:100,grid:{drawOnChartArea:false},ticks:{callback:v=>v+'%'}},
      y:{ticks:{autoSkip:false,callback(value){const label=this.getLabelForValue(value);return label.length>18?label.slice(0,17)+'…':label;}}}
     }
    }
   });
   charts.push(instance);
   const control=pickChart(instance,(keys,event)=>{
    const indices=new Set(keys.map(([index])=>index));
    const selected=reasons.filter((_,i)=>indices.has(i)).flatMap(group=>group.rows.map(entry=>entry.row));
    if(selected.length){reason.value='';details.open=true;}
    if(event?.key!=='Escape'&&(event?.ctrlKey||event?.metaKey)){
     const monthLots=new Set(reasons.flatMap(group=>group.rows.map(entry=>lotKey(entry.row))));
     selected.push(...rows.filter(row=>picked.has(lotKey(row))&&!monthLots.has(lotKey(row))));
    }
    onSelect(selected,canvas);
   },{dragSelection:true,replaceLinkedOnClick:true});
   views.push({canvas,control,reasons});
  }
  details.hidden=!entries.length;
  const prior=reason.value,labels=new Map(entries.map(entry=>[entry.key,entry.label]));
  reason.replaceChildren(new Option('전체 사유',''),...[...labels].sort((a,b)=>a[1].localeCompare(b[1])).map(([key,label])=>new Option(label,key)));
  reason.value=labels.has(prior)?prior:'';
  synchronize(picked);
 }
 month.onchange=customer.onchange=drawParetos;
 reason.onchange=drawDetails;
 details.ontoggle=drawDetails;
 drawParetos();
 return synchronize;
}
function render(){
 const customer=$('#customers').value,rows=visibleRows().filter(r=>!customer||customer===r.customer),now=today();
 const daily=balances(rows,now);
 const firstDay=new Date(Date.parse(now)-6*86400000).toISOString().slice(0,10);
 daily.days=daily.days.filter(({day})=>day>=firstDay);
 daily.summaryRows=daily.summaryRows.filter(([day])=>day>=firstDay);
 let selectedLots=new Set(),selectedHoldRows=null,selectedDates=[],dailyControl,customerControl;
 const isSelected=row=>selectedHoldRows?selectedHoldRows.has(row):selectedLots.has(lotKey(row));
 const synchronizeParetos=['hold','release'].map(kind=>renderMonthlyPareto(rows,now,selectLots,kind));
 const days=daily.days.map(row=>row.day);
 const sets=dailySeries(daily,[...new Set(all.map(row=>row.customer))].sort());
 const matchesDaily=(row,[index,series])=>{
  const date=days[index],{customer,key}=sets[series];
  if(customer&&row.customer!==customer)return false;
  if(key==='holds')return dateOf(row.start)===date;
  if(key==='releases')return row.end&&dateOf(row.end)===date;
  return dateOf(row.start)<=date&&(!row.end||dateOf(row.end)>date);
 };
 const host=$('#detail'),active=remaining(rows,now),firstHold=firstHolds(rows);
 function show(){
  const dates=selectedDates.length?selectedDates:[now];
  const released=rows.filter(r=>r.end&&dateOf(r.end)<=now&&(selectedDates.length
   ?dates.includes(dateOf(r.end))||dates.includes(dateOf(r.start))
   :dateOf(r.end)>=firstDay));
  const dayLabel=stamp=>dateOf(stamp).slice(5).split('-').map(Number).join('/');
  const matched=rows.filter(isSelected);
  const entries=[
   ...active.map(row=>({row,status:dayLabel(row.start)+' Holded',style:'current'})),
   ...[...new Set([...released,...[...matched].filter(row=>!active.includes(row)&&row.end&&dateOf(row.end)<=now)])]
    .map(row=>({row,status:dayLabel(row.end)+' Released',style:'released'}))
  ];
  // Stable partition keeps the original order within both groups. Rebuilding
  // entries without a chart selection restores the original row order.
  if(selectedLots.size)entries.sort((a,b)=>Number(isSelected(b.row))-Number(isSelected(a.row)));
  $('#detailTitle').textContent='Hold Lot List · '+(selectedDates.length?dates.join(', '):firstDay+' ~ '+now);
  const detailControl=table(host,['Customer','Lot','Device','공정','Hold date','Release date','경과일','Unit Qty','Hold 사유 & Release Comment','Status'],
   entries.map(({row:r,status})=>[r.customer,r.lot,r.device,operationLabel(r.operation),dateOf(r.start),r.end?dateOf(r.end):'',age(r,r.end&&dateOf(r.end)<=now?dateOf(r.end):now),r.qty,r.reason||r.code,status]),
   entries.map(({row,style})=>'hold-'+style+(style==='current'&&firstHold.get(lotKey(row))<row.start?' repeat-hold':'')),{onSelect:indices=>selectLots(indices.map(i=>entries[i].row),host)});
  detailControl.selectWhere(i=>isSelected(entries[i].row));
  if(selectedLots.size)host.scrollTop=0;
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
  maintainAspectRatio:false,animation:false,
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
 },options:{maintainAspectRatio:false,animation:false,plugins:{tooltip:{callbacks:{label:ctx=>ctx.datasetIndex===0?ctx.raw+' Lot · 전체의 '+(ctx.raw/active.length*100).toFixed(1)+'%':'누적 '+ctx.raw.toFixed(1)+'%'}}},scales:{y:{beginAtZero:true,ticks:{precision:0}},share:{position:'right',min:0,max:100,ticks:{callback:v=>v+'%'},grid:{drawOnChartArea:false}}}}});
 function selectLots(picked,skip,dates=[]){
  selectedLots=new Set(picked.map(lotKey));
  selectedHoldRows=skip==='customer'?new Set(picked):null;
  selectedDates=dates;
  const linked=rows.filter(row=>selectedLots.has(lotKey(row)));
  if(skip!=='daily'){
   dailyControl.selectWhere((i,j)=>linked.some(row=>matchesDaily(row,[i,j])));
  }
  if(skip!=='customer'){
   const activePicked=new Set(active.filter(isSelected).map(row=>row.customer));
   customerControl.selectWhere((i,j)=>j===0&&activePicked.has(ranked[i][0]));
  }
  synchronizeParetos.forEach(sync=>sync(selectedLots,skip));
  if(skip!==host||!picked.length){
   show();
   if(skip===host)host.querySelector('table')?.focus({preventScroll:true});
  }
 }
 dailyControl=pickChart(chart,keys=>{
  const picked=rows.filter(row=>keys.some(key=>matchesDaily(row,key)));
  selectLots(picked,'daily',[...new Set(keys.map(([i])=>days[i]))].sort());
 },{dragSelection:true,replaceLinkedOnClick:true,isSelectable:(i,j)=>sets[j].data[i]!=null&&(sets[j].key==='closing'||sets[j].data[i]>0)});
 customerControl=pickChart(customerChart,keys=>{
  const pickedCustomers=new Set(keys.map(([i])=>ranked[i][0]));
  selectLots(active.filter(row=>pickedCustomers.has(row.customer)),'customer');
 },{dragSelection:true,replaceLinkedOnClick:true});
 show();
}
function refreshView(){
 const visible=visibleRows(),customers=customerOrder(visible,today());
 const select=$('#customers'), last=select.value;
 select.replaceChildren(new Option('전체 고객',''),...customers.map(customer=>new Option(customer,customer)));
 select.value=customers.includes(last)?last:'';
 overviewDirty=true;
 if(!$('#holdOverview').hidden){render();overviewDirty=false;}
 if(!$('#lotHistory').hidden)renderLotHistory();
 $('#status').textContent=visible.length+'건의 Hold 이력';
}
function update(events){
 all=episodes(events);
 refreshView();
}
let events=new Map();const eventKey=r=>JSON.stringify([r.customer,r.lot,r.start,r.kind]);
const cacheKey='snapshot:qaMesHoldEvents';
function cacheEvents(){return QAReportCache.write(cacheKey,[...events.values()]).catch(()=>{})}
if(importWorker){
 QAAutoMail.start('meshold',()=>true,async file=>{
  const row=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
  if(!row.lot||!row.customer||!/^\d{14}$/.test(row.start)||!['release','hold'].includes(row.kind))throw Error('메일 형식 확인 필요');
  await publish(collection,eventKey(row),row);
 });
}else{
 let rendered=false,refreshing=false;
 const cacheReady=QAReportCache.read(cacheKey).then(saved=>{
  if(!Array.isArray(saved)||!saved.length)return;
  for(const row of saved)events.set(eventKey(row),row);
  update([...events.values()]);
  rendered=true;
 }).catch(()=>{});
 const reload=$('#reload');
 const historyReload=$('#historyReload');
 const historyInput=$('#historyLot');
 $('#overviewTab').onclick=()=>showHistory(false);
 $('#historyTab').onclick=()=>{showHistory(true);historyInput.focus();};
 $('#lotHistoryForm').onsubmit=event=>{event.preventDefault();historyQuery=historyInput.value.trim();renderLotHistory();};
 const linkedLot=new URLSearchParams(location.search).get('qaLot')?.trim();
 if(linkedLot){historyQuery=historyInput.value=linkedLot;showHistory(true);}
 async function refresh(){
  if(refreshing)return;
  refreshing=true;
  reload.disabled=true;
  historyReload.disabled=true;
  if(!$('#lotHistory').hidden&&!rendered)$('#lotHistoryStatus').textContent='Hold 이력을 불러오는 중입니다.';
  try{
   await cacheReady;
   let failed=0;
   const list=await history(collection,'',undefined,()=>{failed++;});
   let changed=false;
   for(const row of list){
    const key=eventKey(row);
    if(JSON.stringify(events.get(key))===JSON.stringify(row))continue;
    events.set(key,row);
    changed=true;
   }
   if(changed||!rendered){update([...events.values()]);rendered=true;}
   else {
    $('#status').textContent=visibleRows().length+'건의 Hold 이력';
    if(!$('#lotHistory').hidden)renderLotHistory();
   }
   if(changed)await cacheEvents();
   const latest=[...events.values()].reduce((day,row)=>row.start>day?row.start:day,'');
   $('#status').textContent=[visibleRows().length+'건의 Hold 이력',latest&&'최신 이벤트 '+dateOf(latest),failed&&failed+'건 조회 실패'].filter(Boolean).join(' · ');
  }catch(error){$('#status').textContent=error.message;$('#lotHistoryStatus').textContent='Hold 이력 조회 실패 · '+error.message;}
  finally{refreshing=false;reload.disabled=false;historyReload.disabled=false;}
 }
 $('#customers').onchange=render;
 showApl.onchange=refreshView;
 reload.onclick=refresh;
 historyReload.onclick=refresh;
 window.addEventListener('focus',refresh);
 refresh();
}
