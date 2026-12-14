import {yieldAxis,yieldNumbers} from './yield-chart.js?v=20261211-weekly-qty';
import {pickChart,pickTable} from '../../shared/trend-selection.js?v=20261202-mnt';
import '../../shared/extra-yield-core.js?v=99';
import {connection,rows,hash} from '../../shared/qa-cloud.js?v=85';
import {doc,writeBatch} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js';
import {leadNumber} from '../dedicated-machine-list/machine-core.js?v=20261211-bosten';

const normalize = value => String(value ?? '').trim().toUpperCase();

function deviceLeadKeys(device) {
 const exact = normalize(device);
 const family = /^(M88DR\d+RCD\d{2})(?:[A-Z]\d+)?(?:-\d+[A-Z]*)?$/.exec(exact)?.[1];
 if (!family) return [exact];
 const model = exact.replace(/(-\d+)[A-Z]+$/, '$1');
 return [exact, 'model:' + model, 'family:' + family];
}

function indexLeadCounts(records) {
 const index = new Map();
 for (const record of records) {
  if (normalize(record.customer) !== 'MNT' || normalize(record.kind) !== 'AI') continue;
  const [, pkg, leadCode] = normalize(record.number).split('-');
  const lead = leadNumber(leadCode);
  if (!lead) continue;
  const devices = record.devices?.length ? record.devices : String(record.device || '').split(/[,;\r\n]+/);
  for (const key of devices.filter(device => normalize(device)).flatMap(deviceLeadKeys)) {
   if (!index.has(key)) index.set(key, []);
   index.get(key).push({pkg, lead});
  }
 }
 return index;
}

function vmLead(index, row) {
 const matches = deviceLeadKeys(row.device).map(key => index.get(key)).find(Boolean) || [];
 const samePackage = matches.filter(match => match.pkg === normalize(row.pk));
 const leads = new Set((samePackage.length ? samePackage : matches).map(match => match.lead));
 return leads.size === 1 ? [...leads][0] : '';
}

export function mountVM({esc,table,fmt,onChange=()=>{}}){const $=id=>document.getElementById(id);let data=[],charts=[],busy=false;const key='qa-mnt-vm-v1',merge=(a,b)=>{const m=new Map(a.map(r=>[r.id,r]));for(const r of b)if(!m.has(r.id)||m.get(r.id).reportDate<=r.reportDate)m.set(r.id,r);return [...m.values()];};try{data=JSON.parse(localStorage.getItem(key)||'[]');}catch{}
let groupBy = 'lead', leadIndex = new Map(), leadLookup, leadsLoaded = false;
const groupButtons = [...$('vmGroup').querySelectorAll('button')];
function loadLeads(refresh = false) {
 if (leadLookup || (leadsLoaded && !refresh)) return;
 $('vmLeadStatus').textContent = 'AI Comparison에서 Lead Count를 확인하는 중입니다.';
 leadLookup = rows('aibiDocuments').then(records => {
  leadIndex = indexLeadCounts(records);
  leadsLoaded = true;
  $('vmLeadStatus').textContent = '';
  if (groupBy === 'lead' && !$('vmPanel').hidden) render();
 }).catch(() => {
  $('vmLeadStatus').textContent = 'AI Comparison의 Lead Count를 불러오지 못했습니다. Firestore 새로고침으로 다시 확인할 수 있습니다.';
 }).finally(() => { leadLookup = null; });
}
function show() {
 if (groupBy === 'lead') loadLeads();
 render();
}
for (const button of groupButtons) button.onclick = () => {
 const next = button.dataset.vmGroup;
 if (next === groupBy) return;
 groupBy = next;
 for (const option of groupButtons) {
  const active = option === button;
  option.classList.toggle('active', active);
  option.setAttribute('aria-pressed', active);
 }
 show();
};
const cacheReady=(async()=>{
 try{data=merge(data,(await QAReportCache.read(key))||[]);}catch{}
})();
async function cacheVM(){
 try{await QAReportCache.write(key,data);}catch{}
}

function result(lot){const norm=v=>String(v||'').trim().toUpperCase();const rr=data.filter(r=>[r.lot,r.custLot,r.waferLot].some(v=>norm(v)===norm(lot)));return '<h3>VM Yield</h3>'+(rr.length?table(['WW','Device','Package','Lot','VM In','VM Out','VM Rej','VM Yield %'],rr.map(r=>[r.ww,r.device,r.pk,r.lot,r.input,r.output,r.reject,r.input>0?r.output/r.input*100:null])):'<p>해당 Lot의 VM 기록이 없습니다.</p>');}
function render(){
 $('vmLeadStatus').hidden = groupBy !== 'lead';
 charts.forEach(c=>c.destroy());charts=[];const host=$('vmCharts');host.innerHTML='';const resets=[],reset=document.createElement('button');reset.className='sheet-reset';reset.textContent='전체 보기';reset.onclick=()=>resets.forEach(f=>f());host.append(reset);const previous=$('vmPackage').value,packages=[...new Set(data.map(r=>r.pk).filter(Boolean))].sort();$('vmPackage').innerHTML='<option value="">전체 PKG Type</option>'+packages.map(p=>'<option value="'+esc(p)+'">'+esc(p)+'</option>').join('');$('vmPackage').value=packages.includes(previous)?previous:'';const q=$('vmDevice').value.trim().toUpperCase(),groups=new Map();for(const r of data){if(r.date>$('vmTo').value||new Date(r.date).getTime()+6*86400000<new Date($('vmFrom').value).getTime()||![r.device,r.pk,r.size].join(' ').toUpperCase().includes(q)||($('vmPackage').value&&r.pk!==$('vmPackage').value))continue;const lead=vmLead(leadIndex,r);
 const deviceGroup=r.device+' · '+r.pk+' / '+r.size;
 const k=groupBy==='pk'?'PKG Type '+(r.pk||'미기재'):
  groupBy==='lead'?(lead?'LD '+lead:deviceGroup+' · Lead 미확인'):deviceGroup;
 if(!groups.has(k))groups.set(k,new Map());const weeks=groups.get(k);if(!weeks.has(r.ww))weeks.set(r.ww,{ww:r.ww,input:0,output:0,reject:0,rows:[]});const w=weeks.get(r.ww);w.rows.push(r);w.input+=r.input||0;w.output+=r.output||0;w.reject+=r.reject||0;}const orderedGroups = [...groups];
 if (groupBy === 'lead') {
  const number = name => Number(/^LD (\d+)$/.exec(name)?.[1] || Infinity);
  orderedGroups.sort(([a],[b]) => number(a) - number(b) || a.localeCompare(b));
 }
 for(const [name,weeks] of orderedGroups){const ww=[...weeks.values()].sort((a,b)=>a.ww.localeCompare(b.ww)),box=document.createElement('article');box.className='card per-trend-pair';box.innerHTML='<div class="trend-left">'+'<h2>'+esc(name)+'</h2><div class="chart"><canvas></canvas></div>'+table(['WW','VM In','VM Out','VM Rej','Yield %'],ww.map(w=>[w.ww,w.input,w.output,w.reject,w.input?w.output/w.input*100:null]))+'</div>';const detail=document.createElement('div');detail.className='trend-detail';box.append(detail);const draw=rr=>{detail.innerHTML='<h2>VM Lot 상세</h2>'+table(['WW','Device','PK','Lot','Customer Lot','Wafer Lot','In Qty','Out Qty','Rej Qty','Yield %'],rr.map(r=>[r.ww,r.device,r.pk,r.lot,r.custLot,r.waferLot,r.input,r.output,r.reject,r.input?r.output/r.input*100:null]));
 pickTable(detail.querySelector('table'),{onSelect:indices=>{
  const selected=new Set(indices.map(i=>rr[i]));
  controls.selectWhere(i=>ww[i].rows.some(row=>selected.has(row)));
  if(!indices.length){draw(all);detail.querySelector('table')?.focus({preventScroll:true});}
 }});
 };
 const all=ww.flatMap(w=>w.rows);
 const rates=ww.map(w=>w.input?w.output/w.input*100:null);
 host.append(box);const chart=new Chart(box.querySelector('canvas'),{type:'bar',data:{labels:ww.map(w=>w.ww),datasets:[...['input','output','reject'].map((k,i)=>({label:['VM In','VM Out','VM Rej'][i],data:ww.map(w=>w[k]),backgroundColor:['#1498e4','#13b8ca','#d72baf'][i],order:2,yAxisID:'qty'})),{type:'line',label:'VM Yield %',showYieldValue:true,data:rates,borderColor:'#891ec5',backgroundColor:'#891ec5',pointRadius:4,borderWidth:2,order:0,yAxisID:'rate'}]},plugins:[yieldNumbers(fmt)],options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}},scales:{qty:{position:'right',beginAtZero:true,title:{display:true,text:'Qty'},grid:{drawOnChartArea:false}},rate:{...yieldAxis(rates),position:'left'}}}});
 charts.push(chart);
 const controls=pickChart(chart,keys=>{
  const weeks=new Set(keys.map(([i])=>i));
  draw(weeks.size?ww.filter((_,i)=>weeks.has(i)).flatMap(w=>w.rows):all);
 },{dragSelection:true});
 resets.push(()=>{controls.selectWhere(()=>false);draw(all);});draw(all);
 }if(!groups.size)host.textContent='해당 기간의 VM 데이터가 없습니다.';}
async function load(refreshLeads = false){if(refreshLeads)loadLeads(true);await cacheReady;render();onChange();try{data=merge(data,await rows('mntVMYieldRecords'));await cacheVM();render();onChange();}catch(e){$('vmStatus').textContent='VM Firestore 조회 실패: '+e.message;}}
async function ingest(file){if(busy)throw Error('VM 가져오기 중');busy=true;try{await cacheReady;const w=XLSX.read(await file.arrayBuffer(),{type:'array',raw:true}),incoming=ExtraYieldCore.vm(XLSX.utils.sheet_to_json(w.Sheets[w.SheetNames[0]],{header:1,defval:'',raw:true}),file.name);if(!incoming.length)throw Error('VM 데이터 없음');const merged=merge(await rows('mntVMYieldRecords'),incoming),ids=new Set(incoming.map(r=>r.id)),db=await connection(),save=merged.filter(r=>ids.has(r.id));for(let i=0;i<save.length;i+=300){const b=writeBatch(db);for(const r of save.slice(i,i+300))b.set(doc(db,'mntVMYieldRecords',await hash(r.id)),r);await b.commit();}data=merge(data,merged);await cacheVM();render();onChange();$('vmStatus').textContent=incoming.length+'개 VM Lot 저장 완료';}finally{busy=false;}}
$('vmFrom').value=$('from').value;$('vmTo').value=$('to').value;for(const id of ['vmFrom','vmTo','vmDevice','vmPackage'])$(id).onchange=render;load();return {ingest,result,show,load,ready:()=>!busy};}
