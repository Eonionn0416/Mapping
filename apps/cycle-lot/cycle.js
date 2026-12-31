import {rankLots} from '../../shared/window-rank.js';
import {pickChart,pickTable} from '../../shared/trend-selection.js?v=202612-cycle-commonality';
import {ingest,load} from './data.js?v=20261231-cycle-status';
const $=s=>document.querySelector(s),san=new URLSearchParams(location.search).has('san2');
let records=[],customer='All',plots=[];
$('h1').textContent=san?'SAN2 · 공정별 Window time':'Cycle Time Lot Trend Chart';
const colors=['#91c4c5','#2d7180','#74aeb2','#4a9099'];
const significant=p=>Number.isFinite(p)&&p<.05;
const printP=p=>p==null?'—':p<.0001?'<0.0001':p.toFixed(4);
const flagged=r=>significant(r.allP)||significant(r.ownP);
function rankProcess(rows){
 const customers=new Map();
 for(const row of rows){
  row.hours=row.ct*24;
  if(!customers.has(row.customer))customers.set(row.customer,[]);
  customers.get(row.customer).push(row);
 }
 for(const {row,p} of rankLots(rows,'both'))row.allP=p;
 for(const group of customers.values())for(const {row,p} of rankLots(group,'both'))row.ownP=p;
}
function details(host,rows,onSelect){
 const table=document.createElement('table');host.append(table);
 const headers=['고객','Lot','Device',san?'ASSY/TEST 시작일':'공정 In time','Qty','CT (days)','전체 고객 p','동일 고객 p'];
 const head=table.createTHead().insertRow();
 for(const title of headers){const th=document.createElement('th');th.textContent=title;head.append(th)}
 const body=table.createTBody();
 for(const r of rows){
  const tr=body.insertRow();
  if(flagged(r))tr.classList.add('significant');
  for(const value of [r.customer,r.lot,r.device,r.start,r.qty,r.ct,printP(r.allP),printP(r.ownP)])tr.insertCell().textContent=value;
 }
 return pickTable(table,{onSelect});
}
const operationOrder = 'D/B AIN W/I LMN B/G L/G D/S 2ND SAU C/A DFX PB2 PSU U/F UFC 3RD A/M PS3 M/D PMC LMK PCL SBM SGN ICO EVI S31'.split(' ');
const operationCodes = 'S01 N11 2 14 3 8 10 20 438 441 451 67 94 95 96 60 66 87 100 105 203 495 500 510 512 290 S31'.split(' ');
function processRank(process) {
 const key = String(process).trim().toUpperCase().split(/\s+/)[0].replace(/^0+(?=\d)/,'');
 const rank = Math.max(operationOrder.indexOf(key), operationCodes.indexOf(key));
 return rank < 0 ? Infinity : rank;
}
function offsetDay(day, offset) {
 const date = new Date(day + 'T12:00:00Z');
 date.setUTCDate(date.getUTCDate() + offset);
 return date.toISOString().slice(0,10);
}
function render(){
 for(const plot of plots)plot.destroy();plots=[];$('#cards').replaceChildren();
 const groups=new Map(),q=$('#query').value.trim().toUpperCase(),lookup=customer==='lookup',all=customer==='All';
 const from=$('#from').value,to=$('#to').value,container=$('#cards');
 if(!from||!to||from>to){container.textContent='조회 기간을 확인하세요.';return}
 if(lookup&&!q){container.textContent='Device 또는 Lot을 입력하고 조회하세요.';return}
 for(const r of records){
  if(r.date<from||r.date>to)continue;
  if(!groups.has(r.process))groups.set(r.process,[]);
  groups.get(r.process).push({...r});
 }
 const nav=document.createElement('nav'),cards=document.createElement('div');
 if(all){
  const browser=document.createElement('div');browser.className='cycle-browser';
  nav.setAttribute('aria-label','공정 목록');browser.append(nav,cards);container.append(browser);
 }else container.append(cards);
 let count=0;
 for(const [process,population] of [...groups].sort(([a],[b])=>processRank(a)-processRank(b)||a.localeCompare(b))){
  const rows=population.filter(r=>(all||lookup||r.customer===customer)&&[r.lot,r.device,r.wafer].some(v=>String(v??'').toUpperCase().includes(q)));
  if(!rows.length)continue;
  count++;rankProcess(population);
  if(!all){buildProcessCard(process,rows,from,to,lookup,cards);continue}
  const button=document.createElement('button');
  button.textContent=process;button.setAttribute('aria-pressed','false');nav.append(button);
  let card;
  function toggle(){
   if(card){
    const chart=Chart.getChart(card.querySelector('canvas'));
    chart?.destroy();plots=plots.filter(p=>p!==chart);
    card.remove();card=null;
   }else card=buildProcessCard(process,rows,from,to,lookup,cards);
   button.setAttribute('aria-pressed',String(!!card));
  }
  button.onclick=toggle;
  if(rows.some(flagged))toggle();
 }
 if(!count)$('#cards').textContent='해당 기간에 일치하는 공정 기록이 없습니다.';
}
function buildProcessCard(process,rows,from,to,lookup,parent){
 const card=document.createElement('section');card.className='cycle-card';
 card.innerHTML='<h2></h2><div class="cycle-row"><div class="cycle-plot"><canvas></canvas></div><div class="cycle-scroll"></div></div>';
 card.querySelector('h2').textContent=process;
 parent?.append(card);
 const scatter=san||lookup;
 const grouped=new Map();
 const dates=[];
 if(!scatter)for(let d=from;d<=to;d=offsetDay(d,1)){dates.push(d);grouped.set(d,[])}
 for(const r of rows)grouped.get(r.date)?.push(r);
 const points=rows.map((r,i)=>({x:scatter?Date.parse(String(r.start||r.date).replace(/\//g,'-').replace(' ','T')):dates.indexOf(r.date),y:r.ct,index:i}))
  .filter(p=>Number.isFinite(p.x)&&(scatter||flagged(rows[p.index])));
 const devices=[...new Set(rows.map(r=>r.device))].sort();
 const datasets=scatter?[]:devices.map((device,i)=>({
  label:device,order:2,backgroundColor:colors[i%colors.length],yAxisID:'qty',stack:'Qty',
  data:dates.map(d=>grouped.get(d).reduce((n,r)=>n+(r.device===device?(Number(r.qty)||0):0),0))
 }));
 if(!scatter)datasets.push({type:'line',label:'평균 CT (days)',order:1,yAxisID:'ct',borderColor:'#15626c',
  data:dates.map(d=>{const rs=grouped.get(d);return rs.length?rs.reduce((n,r)=>n+r.ct,0)/rs.length:null})
 });
 datasets.push({type:'scatter',label:scatter?'Lot CT':'유의차 Lot',order:0,yAxisID:'ct',data:points,
  pointRadius:5,pointStyle:points.map(p=>significant(rows[p.index].allP)?'rectRot':'circle'),
  backgroundColor:points.map(p=>significant(rows[p.index].ownP)?'#b5283e':significant(rows[p.index].allP)?'#7052a0':'#2d7180')
 });
 const chart=new Chart(card.querySelector('canvas'),{type:scatter?'scatter':'bar',data:{labels:dates,datasets},options:{
  maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{afterLabel(c){const r=rows[c.raw?.index];return r?r.lot+' · 전체 p '+printP(r.allP)+' · 동일 고객 p '+printP(r.ownP):''}}}},
  scales:{
   x:scatter?{type:'linear',ticks:{maxTicksLimit:5,callback:t=>new Date(t).toISOString().slice(0,10)}}:{type:'category',stacked:true},
   ct:{position:'left',beginAtZero:true,title:{display:true,text:'CT (days)'}},
   ...(scatter?{}:{qty:{position:'right',stacked:true,beginAtZero:true,title:{display:true,text:'Qty'},grid:{drawOnChartArea:false}}})
  }
 }});
 plots.push(chart);
 function rowsAt(i,j){
  if(j===datasets.length-1){
   const point=points[i];return points.filter(p=>p.x===point?.x&&p.y===point.y).map(p=>rows[p.index]);
  }
  const group=grouped.get(dates[i])||[];
  return j===devices.length?group:group.filter(r=>r.device===devices[j]);
 }
 const tableControl=details(card.querySelector('.cycle-scroll'),rows,indices=>{
  const picked=new Set(indices.map(i=>rows[i]));
  chartControl.selectWhere((i,j)=>rowsAt(i,j).some(r=>picked.has(r)));
 });
 const chartControl=pickChart(chart,keys=>{
  const picked=new Set(keys.flatMap(([i,j])=>rowsAt(i,j)));
  tableControl.selectWhere(i=>picked.has(rows[i]));
 },{dragSelection:true});
 return card;
}
async function refresh(){records=await load(san);const nav=$('nav');nav.replaceChildren();for(const c of ['lookup','All',...new Set(records.map(r=>r.customer))]){const b=document.createElement('button');b.textContent=c==='lookup'?'Lot 통합 조회':c;b.setAttribute('aria-current',c===customer);b.onclick=()=>{customer=c;$('#query').value='';for(const t of nav.children)t.setAttribute('aria-current',t===b);render()};nav.append(b)}render();
 const latestStart=records.reduce((latest,row)=>row.date>latest?row.date:latest,'');
 const latestReport=records.latestReport.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
 $('#state').textContent=[records.length+'개 공정 기록',latestReport&&'최신 보고일 '+latestReport,latestStart&&'최신 공정 In '+latestStart,records.failed&&records.failed+'개 보고서 조회 실패'].filter(Boolean).join(' · ');
}
function fail(e){$('#state').textContent=e.message}
const now=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});$('#to').value=now;$('#from').value=offsetDay(now,san?-30:-9);
const linked=new URLSearchParams(location.search);
if(linked.get('qaLot')){
 customer='lookup';
 $('#query').value=linked.get('qaLot');
 if(/^\d{4}-\d{2}-\d{2}$/.test(linked.get('qaDate')||''))$('#from').value=$('#to').value=linked.get('qaDate');
}
if (!san) {
 for (const [field, other, step] of [['#from','#to',9],['#to','#from',-9]]) {
  $(field).required=true;
  $(field).addEventListener('change',()=>{if (customer!=='lookup' && $(field).value) $(other).value=offsetDay($(field).value,step)});
 }
}
$('form').onsubmit=e=>{e.preventDefault();render()};$('#refresh').onclick=()=>refresh().catch(fail);$('input[type=file]').onchange=async e=>{try{for(const f of e.target.files)await ingest(f);await refresh()}catch(err){fail(err)}};
QAAutoMail.start('sanct',()=>true,ingest);
if(window.parent===window||!new URLSearchParams(location.search).has('qaImportWorker'))refresh().catch(fail);
