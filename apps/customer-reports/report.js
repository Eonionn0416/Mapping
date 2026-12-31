import {pickChart,pickTable} from '../../shared/trend-selection.js?v=20261202-inventory';
import {publish,history} from '../../shared/report-history.js';
import {parseNBM} from './nbm-core.js?v=20261203-lot-commonality';
import {renderNBM} from './nbm-view.js?v=20261211-mlt-significance';
import {sanDailyFilename,parseDaily,mergeDaily,dailyWindow,dailyLotMatches} from '../mnt-yield-trend/daily-core.js?v=20261228';
import {makeDailyPanel} from '../mnt-yield-trend/daily.js?v=20261229-daily-basis';
const $=s=>document.querySelector(s);
const linkedQuery=new URLSearchParams(location.search);
const qct=linkedQuery.get('report')==='qct';
const collection=qct?'qaQctLoss':'qaSanInventory';
let tab=qct?'qct':'daily',records=[],charts=[],ppmLog=false,qctWeeks=1,qctOffset=0;
const names={lotcommon:'Lot Commonality',daily:'Daily Yield',trend:'Trend · NBM',ctq:'CTQ',sip:'SIP Inventory',pcb:'PCB Inventory',qct:'Device Trend',lot:'Lot Pareto'};
const elem=(tag,parent,value)=>{const el=document.createElement(tag);parent.append(el);if(value!=null)el.textContent=value;return el};
function table(parent,headers,rows,selection){
 const wrap=elem('div',parent);wrap.className='scroll';const t=elem('table',wrap),head=elem('tr',elem('thead',t));
 headers.forEach(h=>elem('th',head,h));const body=elem('tbody',t);
 for(const row of rows){const tr=elem('tr',body);row.forEach(v=>elem('td',tr,v==null||v===''?'—':v))}
 return pickTable(t,selection);
}
const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
function parse(file,bytes){
 if(!qct&&sanDailyFilename.test(file.name)){
  const rows=parseDaily(XLSX.read(bytes,{type:'array'}),XLSX,file.name);
  const stamp=file.name.match(/\d{10}/)[0];
  return {kind:'daily',date:stamp.replace(/^(....)(..)(..)..$/,'$1-$2-$3'),stamp,rows};
 }
 if(!qct&&/^NBM Report\s+WW\d{1,2}_\d{6}/i.test(file.name)){
  const report=parseNBM(bytes,file.name,XLSX),array=new Uint8Array(bytes);let binary='';
  for(let i=0;i<array.length;i+=8192)binary+=String.fromCharCode(...array.subarray(i,i+8192));
  return {...report,originalBase64:btoa(binary)};
 }
 const kind=/^Sandisk Inventory Report/i.test(file.name)?'sip':/^SCK_SAN_PCB_INV_/i.test(file.name)?'pcb':/^QCT_Trigger_Limit_/i.test(file.name)?'qct':null;
 if(!kind||qct!==(kind==='qct'))throw Error('보고서 종류를 확인하세요.');
 const match=file.name.match(/(20\d{2})(\d{2})(\d{2})/);if(!match)throw Error('파일명에 보고일이 없습니다.');
 const wb=XLSX.read(bytes,{type:'array',cellDates:true,raw:true});
 const sheet=wb.Sheets[kind==='sip'?'Format for SIP':kind==='pcb'?'PCB':wb.SheetNames[0]];
 if(!sheet)throw Error('보고서 시트를 찾을 수 없습니다.');
 const data=XLSX.utils.sheet_to_json(sheet,{header:1,defval:null,blankrows:false});
 const first={sip:'TYPE',pcb:'Material No.',qct:'CUST ID'}[kind];
 const i=data.findIndex(r=>String(r[0]).trim()===first);if(i<0)throw Error('보고서 열을 찾을 수 없습니다.');
 const rows=data.slice(i+1).filter(r=>r[0]&&r[kind==='qct'?4:1]).map(r=>r.map(v=>v instanceof Date?iso(v):typeof v==='string'?v.trim():v));
 return {kind,date:match.slice(1).join('-'),rows,name:file.name};
}
async function ingest(file){
 const report=parse(file,await file.arrayBuffer());
 if(report.kind==='daily'&&!report.rows.length){
  $('#status').textContent=file.name+' · Lot 데이터 없음';
  return {empty:true};
 }
 const key=report.stamp||report.date;
 await publish(collection,report.kind+'-'+key,report);
 records=records.filter(r=>r.kind!==report.kind||(r.stamp||r.date)!==key).concat(report);
 render();
}
async function reload(){try{records=await history(collection);render();$('#status').textContent=records.length+'개 보고서'}catch(e){$('#status').textContent=e.message}}
const palette=['#1878b7','#16a5a5','#7970bd','#558374','#627d99','#b16b91','#53975c'];
function group(rows,key){const groups=new Map();for(const r of rows){const k=key(r);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r)}return groups}
function card(title){const box=elem('section',$('#results'));box.className='panel';elem('h2',box,title);return box}
const quantityLabels={
 id:'inventoryQuantity',
 afterDatasetsDraw(chart){
  if(tab!=='sip')return;
  const ctx=chart.ctx;ctx.save();ctx.font='600 11px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  chart.data.datasets.forEach((ds,i)=>chart.getDatasetMeta(i).data.forEach((bar,j)=>{
   const label=Number(ds.data[j]).toLocaleString();
   if(!ds.data[j]||bar.width<ctx.measureText(label).width+4||Math.abs(bar.base-bar.y)<15)return;
   ctx.fillStyle='white';ctx.fillText(label,bar.x,(bar.base+bar.y)/2);
  }));ctx.restore();
 }
};
const qctLossLabels={
 id:'qctLossLabels',
 afterDatasetsDraw(chart){
  const index=chart.data.datasets.findIndex(set=>set.lossLabels);
  if(index<0||!chart.isDatasetVisible(index))return;
  const {ctx,chartArea}=chart,values=chart.data.datasets[index].data,placed=[];
  ctx.save();ctx.font='600 11px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  chart.getDatasetMeta(index).data.forEach((point,i)=>{
   if(!Number.isFinite(values[i])||point.skip)return;
   const label='Cum Yield Loss: '+values[i].toLocaleString('en-US',{maximumFractionDigits:2})+'%';
   const width=ctx.measureText(label).width+12,height=19;
   const x=Math.max(width/2+3,Math.min(chart.width-width/2-3,point.x));
   const candidates=[-10,10,-32,32,-54,54,-76,76].map(offset=>offset<0?point.y+offset-height:point.y+offset);
   for(let y=4;y+height<chartArea.bottom;y+=height+3)candidates.push(y);
   const y=candidates.find(y=>y>=4&&y+height<=chartArea.bottom&&placed.every(box=>
    Math.abs(x-box.x)>=(width+box.width)/2+3||y+height+3<=box.y||y>=box.y+height+3));
   if(y===undefined)return;
   placed.push({x,y,width});
   if(Math.abs(y+height/2-point.y)>23){
    ctx.beginPath();ctx.moveTo(point.x,point.y);ctx.lineTo(x,y>point.y?y:y+height);
    ctx.strokeStyle='#8099ad';ctx.lineWidth=1;ctx.stroke();
   }
   ctx.beginPath();ctx.roundRect(x-width/2,y,width,height,4);
   ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#bdcddd';ctx.lineWidth=1;ctx.stroke();
   ctx.fillStyle='#17334e';ctx.fillText(label,x,y+height/2);
  });
  ctx.restore();
 }
};
function plot(parent,labels,sets,choose,stack=true,legend=true,log=false){
 const showLossLabels=sets.some(s=>s.lossLabels);
 const box=elem('div',parent);box.className='plot';
 const canvas=elem('canvas',box);
 for(const set of sets)set.order=set.type==='line'?0:1;
 const positive=log?sets[0].data.filter(v=>Number.isFinite(v)&&v>0):[];
 const y=log?{type:'logarithmic',min:positive.length?10**(Math.floor(Math.log10(Math.min(...positive)))-1):1,title:{display:true,text:'Total Defect PPM (log)'}}:{stacked:stack,beginAtZero:true};
 charts.push(new Chart(canvas,{type:'bar',plugins:[quantityLabels,qctLossLabels],data:{labels,datasets:sets},options:{responsive:true,maintainAspectRatio:false,layout:{padding:{top:showLossLabels?24:0}},plugins:{legend:{display:legend}},interaction:{intersect:true},onClick:(_,hits)=>{if(hits.length)choose(hits[0].index,hits[0].datasetIndex)},scales:{x:{stacked:stack,...(qct&&tab==='qct'?{ticks:{autoSkip:true,maxTicksLimit:8,maxRotation:30}}:{})},y,...(sets.some(s=>s.yAxisID==='loss')?{loss:{position:'right',title:{display:true,text:tab==='lot'?'누적 (%)':'Yield Loss (%)'},grid:{drawOnChartArea:false}}}:{})}}}));
 return pickChart(charts.at(-1),choose,{dragSelection:true});
}
const sum=(rows,i)=>rows.reduce((a,r)=>a+(Number(r[i])||0),0);
function inventory(reports,query){
 const pcb=tab==='pcb', key=0,qty=pcb?6:6;
 const daily=reports.map(r=>({...r,rows:r.rows.filter(row=>!query||String(row[pcb?0:1]).toUpperCase().includes(query))}));
 const types=[...new Set(daily.flatMap(d=>d.rows.map(row=>row[key])))].sort();
 const box=card(pcb?'Material No · Available Qty':'Inventory Type · Unit Qty'),pair=elem('div',box);pair.className='pair';const left=elem('div',pair),right=elem('div',pair);
 const headers=pcb?['Material No','Description','Location','IQA Batch','Vendor Lot','Vendor','Available Qty','Blocked Qty','UoM','G/R','Mfg','Exp']:['Type','PN','Wafer Lot','WO/AI complete date','Aging days','Sandisk location','Unit Qty','SCK Oper','Detail DESC'];
 const all=daily.flatMap((report,day)=>report.rows.map(row=>({day,row})));
 const keysFor=(entries,i,j)=>entries.some(entry=>entry.day===i&&entry.row[0]===types[j]);
 function detail(keys=[]){
  right.replaceChildren();
  const entries=keys.length?all.filter(entry=>keys.some(([i,j])=>entry.day===i&&entry.row[0]===types[j])):all.filter(entry=>entry.day===daily.length-1);
  elem('h3',right,keys.length?'선택 재고 상세':daily.at(-1)?.date||'재고 상세');
  table(right,['보고일',...headers],entries.map(e=>[daily[e.day].date,...e.row.slice(0,pcb?12:9)]),{onSelect:indices=>{
   const picked=indices.map(i=>entries[i]);
   control.selectWhere((i,j)=>keysFor(picked,i,j));
   if(!indices.length){detail();right.querySelector('table')?.focus({preventScroll:true});}
  }});
 }
 const control=plot(left,daily.map(d=>d.date),types.map((k,i)=>({label:k,backgroundColor:palette[i%palette.length],data:daily.map(d=>sum(d.rows.filter(r=>r[0]===k),qty))})),detail,true,!pcb);
 detail();
 if(!pcb||!daily.length)return;
 const latest=daily.at(-1),limit=new Date(latest.date+'T12:00:00');const day=limit.getDate();limit.setDate(1);limit.setMonth(limit.getMonth()+6);const end=new Date(limit.getFullYear(),limit.getMonth()+1,0).getDate();limit.setDate(Math.min(day,end));
 const alert=[];for(const [material,rows] of group(latest.rows.filter(r=>Number(r[6])>0||Number(r[7])>0),r=>r[0])){
 const expiry=rows.map(r=>r[11]).filter(Boolean).sort().at(-1);if(expiry&&expiry<=iso(limit))alert.push([material,rows[0][1],[...new Set(rows.map(r=>r[3]))].join(', '),[...new Set(rows.map(r=>r[5]))].join(', '),sum(rows,6),sum(rows,7),expiry])}
 table(card('최종 만료일 6개월 이내 · '+latest.date),['Material No','Description','IQA Batch','Vendor','Available Qty','Blocked Qty','Latest expire date'],alert.sort((a,b)=>a[6].localeCompare(b[6])));
}
function defects(row){const out={};for(let i=10;i<row.length;i+=2)if(row[i])out[row[i]]=(out[row[i]]||0)+(Number(row[i+1])||0);return out}
const qctRoute=['S01','N11','040','520','521','451','095','060','061','098','087','099','100','121','105','203','180','583','584','507','510','589','590','591','502','512','290','S31','N21','305'];
function qctProcessRank(row){
 const code=String(row[9]||'').match(/\(([A-Z0-9]+)\)\s*$/i)?.[1]?.toUpperCase();
 return qctRoute.indexOf(code);
}
function estimateQctQty(rows){
 const estimates=new Map();
 for(const lot of group(rows,r=>JSON.stringify([r[0],r[3],r[4]])).values()){
  const sorted=[...lot].sort((a,b)=>String(a[8]||'').localeCompare(String(b[8]||''))||qctProcessRank(a)-qctProcessRank(b));
  for(let i=sorted.length-2;i>=0;i--){
   const current=sorted[i];
   if(Number(current[6])>0||!current[8])continue;
   const rank=qctProcessRank(current);
   const next=sorted.slice(i+1).find(row=>{
    const nextRank=qctProcessRank(row);
    return row[8]&&row[9]!==current[9]&&(rank<0||nextRank<0||nextRank>rank)&&(estimates.has(row)||Number(row[6])>0);
   });
   if(next)estimates.set(current,(estimates.get(next)??Number(next[6]))+Object.values(defects(current)).reduce((sum,qty)=>sum+qty,0));
  }
 }
 return estimates;
}
function quality(reports,query){
 const unique=new Map();for(const report of reports)for(const r of report.rows)unique.set(JSON.stringify([r[0],r[3],r[4],r[8],r[9]]),r);
 let rows=[...unique.values()].filter(r=>String(r[5]??'').trim().toUpperCase()!=='E').filter(r=>tab==='lot'?String(r[4]).toUpperCase()===query:String(r[3]).toUpperCase().includes(query)).sort((a,b)=>String(a[8]).localeCompare(String(b[8])));
 const byDevice=group(rows,r=>r[3]);
 if(tab==='qct'){
  const dates=rows.map(row=>String(row[8]).slice(0,10)).filter(day=>/^\d{4}-\d{2}-\d{2}$/.test(day));
  const newest=Date.parse(dates.at(-1)),oldest=Date.parse(dates[0]),dayMs=86400000;
  const span=qctWeeks*7*dayMs;
  qctOffset=Number.isFinite(newest-oldest)?Math.min(qctOffset,Math.floor((newest-oldest)/span)):0;
  qctLater.disabled=!qctOffset;
  qctEarlier.disabled=!Number.isFinite(newest-oldest)||(qctOffset+1)*span>newest-oldest;
  if(Number.isFinite(newest)){
   const end=newest-qctOffset*span,start=end-span+dayMs;
   const isoDay=time=>new Date(time).toISOString().slice(0,10);
   qctRange.textContent=isoDay(start)+' ~ '+isoDay(end);
   rows=rows.filter(row=>{const day=Date.parse(String(row[8]).slice(0,10));return day>=start&&day<=end;});
  }else qctRange.textContent='';
 }
 if(!rows.length){elem('p',$('#results'),tab==='lot'&&!query?'Lot 번호를 입력하세요.':'조회 결과가 없습니다.');return}
 for(const [device,items] of group(rows,r=>r[3])){
 const panel=card(device),pair=elem('div',panel);
 const estimates=estimateQctQty(byDevice.get(device)||items),quantity=r=>estimates.get(r)??Number(r[6]);
 const missing=items.filter(r=>!(quantity(r)>0));
 pair.className='pair qct-charts';
 const inlineList=tab==='qct'&&!missing.length;
 const detailHost=elem('section',inlineList?pair:panel);detailHost.className=inlineList?'qct-lots qct-lots-inline':'qct-lots';
 elem('h3',detailHost,'Lot List');
 const list=elem('div',detailHost);
 const links=[];
 function detail(visible){
  list.replaceChildren();
  table(list,['Device','Lot','Schedule','Qty','Cum Yield Loss','Trans time','OPER','Defect / Qty'],
   visible.map(r=>[...r.slice(3,6),estimates.has(r)?quantity(r)+' (estimate)':r[6],...r.slice(7,10),Object.entries(defects(r)).map(([k,v])=>k+' '+v).join(' / ')]),
   {ctrlWheel:true,onSelect:indices=>{
    const selected=new Set(indices.map(i=>visible[i]));
    for(const link of links){
     link.selection=[];
     link.control.selectWhere((i,j)=>link.rowsAt(i,j).some(row=>selected.has(row)));
    }
   }});
 }
 function addPlot(title,labels,sets,rowsAt,stack=true,log=false){
  const host=elem('section',pair);elem('h3',host,title);
  const link={rowsAt,selection:[]};
  link.control=plot(host,labels,sets,keys=>{
   link.selection=keys;
   const selected=new Set(links.flatMap(chart=>chart.selection.flatMap(([i,j])=>chart.rowsAt(i,j))));
   if(!keys.length){
    for(const other of links){other.selection=[];if(other!==link)other.control.selectWhere(()=>false);}
    detail(items);return;
   }
   detail(items.filter(row=>selected.has(row)));
  },stack,false,log);
  links.push(link);
 }
 if(tab==='lot'){
  const totals=new Map();
  for(const row of items)for(const [mode,qty] of Object.entries(defects(row)))totals.set(mode,(totals.get(mode)||0)+qty);
  const sorted=[...totals].sort((a,b)=>b[1]-a[1]),total=sorted.reduce((sum,r)=>sum+r[1],0);
  let cumulative=0;
  addPlot('Defect Pareto · Qty / 누적 %',sorted.map(r=>r[0]),[
   {label:'Defect Qty',data:sorted.map(r=>r[1]),backgroundColor:palette[0]},
   {type:'line',label:'누적 %',yAxisID:'loss',data:sorted.map(r=>total?100*(cumulative+=r[1])/total:null),borderColor:palette[1]}
  ],i=>items.filter(r=>sorted[i][0] in defects(r)),false);
 }else{
  const modes=[...new Set(items.flatMap(r=>Object.keys(defects(r))))];
  const ppm=(r,count)=>quantity(r)>0?count*1e6/quantity(r):null;
  const bars=ppmLog?[{label:'Total Defect PPM',backgroundColor:palette[0],data:items.map(r=>{
   const total=ppm(r,Object.values(defects(r)).reduce((sum,value)=>sum+value,0));
   return total>0?total:null;
  })}]:modes.map((mode,i)=>({label:mode+' PPM',backgroundColor:palette[i%palette.length],data:items.map(r=>ppm(r,defects(r)[mode]||0))}));
  addPlot(ppmLog?'Total Defect PPM (log) / Cum Yield Loss %':'Defect PPM / Cum Yield Loss %',items.map(r=>r[8]),[
   ...bars,
   {type:'line',label:'Cum Yield Loss %',lossLabels:true,yAxisID:'loss',borderColor:'#21566e',pointRadius:4,pointBackgroundColor:'#21566e',data:items.map(r=>parseFloat(r[7]))}
  ],i=>[items[i]],!ppmLog,ppmLog);
  if(missing.length)addPlot('Defect Qty · 투입 수량 미기재 Lot',missing.map(r=>r[8]),modes.map((mode,i)=>({
   label:mode+' Qty',backgroundColor:palette[i%palette.length],data:missing.map(r=>defects(r)[mode]||0)
  })).filter(series=>series.data.some(Boolean)),i=>[missing[i]]);
 }
 if(inlineList)pair.append(detailHost);
 detail(items);
 }}
let sanDailyUI, sanDailyFilters=dailyWindow();
const sanDailyPreferences={};
const dailyRows=()=>mergeDaily(records.filter(report=>report.kind==='daily').flatMap(report=>report.rows));
function renderSanDaily(rows, lotView) {
 const [from,to]=lotView?['','']:sanDailyFilters;
 sanDailyUI=makeDailyPanel($('#results'),{
  lots:()=>rows,from,to,preferences:lotView?undefined:sanDailyPreferences,
  fmt:value=>value.toLocaleString(undefined,{maximumFractionDigits:3}),
  table(headers,rows){
   const host=document.createElement('div');
   table(host,headers,rows.map(row=>row.map(value=>typeof value==='number'?value.toLocaleString(undefined,{maximumFractionDigits:3}):value)));
   return host.innerHTML;
  }
 },{lotView});
 sanDailyUI.render();
 if(!lotView)for(const [index,id] of ['dailyFrom','dailyTo'].entries()){
  $('#'+id).addEventListener('change',event=>{sanDailyFilters[index]=event.target.value;});
 }
}
function render(){
 sanDailyUI?.destroy();
 charts.forEach(c=>c.destroy());charts=[];$('#results').replaceChildren();
 const query=$('#query').value.trim().toUpperCase();
 if(qct){
  ppmToggle.hidden=tab!=='qct';
  qctPeriod.hidden=tab!=='qct';
  $('#results').classList.toggle('qct-results',tab==='qct');
  ppmToggle.textContent=ppmLog?'PPM 보기 · 로그':'PPM 보기 · 선형';
  ppmToggle.setAttribute('aria-pressed',String(ppmLog));
 }
 if(!qct){
  $('#inventoryPeriod').hidden=['lotcommon','daily'].includes(tab);
  $('#query').hidden=tab==='daily';
  $('form button').hidden=tab==='daily';
 }
 if(!qct&&tab==='daily'){
  $('#searchLabel').textContent='';
  renderSanDaily(dailyRows(),false);
  return;
 }
 if(!qct&&['lotcommon','trend','ctq'].includes(tab)){
  $('#searchLabel').textContent=tab==='lotcommon'?'Lot / Run No / WO#':'WO#';
  if(tab==='lotcommon'&&query){
   const matches=dailyLotMatches(dailyRows(),query);
   if(matches.length)renderSanDaily(matches,true);
  }
  renderNBM($('#results'),records,{tab,query,from:$('#invFrom').value,to:$('#invTo').value,charts,pickChart,pickTable});
  return;
 }
 const reports=records.filter(r=>r.kind===(qct?'qct':tab)&&(qct||(!$('#invFrom').value||r.date>=$('#invFrom').value)&&(!$('#invTo').value||r.date<=$('#invTo').value))).sort((a,b)=>a.date.localeCompare(b.date));
 $('#searchLabel').textContent=tab==='lot'?'Lot':tab==='pcb'?'Material No':qct?'Device':'PN';qct?quality(reports,query):inventory(reports,query);
}
const ppmToggle=qct?elem('button',$('form')):null;
const qctPeriod=qct?elem('span',$('form')):null;
const periodSelect=qct?elem('select',elem('label',qctPeriod,'X축 기간 ')):null;
const qctEarlier=qct?elem('button',qctPeriod,'이전 기간'):null;
const qctLater=qct?elem('button',qctPeriod,'다음 기간'):null;
const qctRange=qct?elem('span',qctPeriod):null;
if(ppmToggle){
 qctPeriod.className='qct-period';
 for(const weeks of [1,2,3,4])elem('option',periodSelect,weeks+'주').value=weeks;
 periodSelect.onchange=()=>{qctWeeks=Number(periodSelect.value);qctOffset=0;render();};
 qctEarlier.type=qctLater.type='button';
 qctEarlier.onclick=()=>{qctOffset++;render();};
 qctLater.onclick=()=>{qctOffset=Math.max(0,qctOffset-1);render();};
 ppmToggle.type='button';
 ppmToggle.title='로그 보기에서는 양수인 Total Defect PPM을 표시합니다.';
 ppmToggle.onclick=()=>{ppmLog=!ppmLog;render();};
}
$('h1').textContent=qct?'QCT Yield Loss':'Sandisk Trend Chart';
if(!qct){const subtitle=elem('p',$('h1').parentNode,'NBM · SIP · PCB Inventory');$('h1').after(subtitle);}
for(const k of qct?['lot','qct']:['lotcommon','daily','trend','ctq','sip','pcb']){const b=elem('button',$('nav'),names[k]);b.setAttribute('aria-current',k===tab);b.onclick=()=>{tab=k;[...$('nav').children].forEach(x=>x.setAttribute('aria-current',x===b));$('#query').value='';render()}}
$('form').onsubmit=e=>{e.preventDefault();qctOffset=0;render()};$('#refresh').onclick=reload;$('#file').onchange=async e=>{try{let saved=0,empty=0;for(const f of e.target.files){if((await ingest(f))?.empty)empty++;else saved++;}$('#status').textContent=[saved?saved+'개 보고서 Firestore 저장 완료':'',empty?empty+'개 보고서 · Lot 데이터 없음':''].filter(Boolean).join(' · ')}catch(err){$('#status').textContent=err.message}e.target.value=''};
if(!qct){
 $('#inventoryPeriod').hidden=false;
 for(const id of ['invFrom','invTo'])$('#'+id).addEventListener('change',render);
}
const linkedTab=linkedQuery.get('qaTab');
const validTabs=qct?['lot','qct']:['lotcommon','daily','trend','ctq','sip','pcb'];
if(validTabs.includes(linkedTab)){
 tab=linkedTab;
 [...$('nav').children].forEach(button=>button.setAttribute('aria-current',String(button.textContent===names[tab])));
 $('#query').value=linkedQuery.get(['lot','lotcommon'].includes(tab)?'qaLot':tab==='qct'?'qaDevice':'qaItem')||'';
 const date=linkedQuery.get('qaDate');
 if(!qct&&date&&['sip','pcb'].includes(tab))$('#invFrom').value=$('#invTo').value=date;
}
await reload();QAAutoMail.startMany((qct?['qct']:['sannbm','saninv','sanpcb']).map(group=>({group,label:group,ready:()=>true,importer:ingest})),{label:'보고서 자동 가져오기'});
