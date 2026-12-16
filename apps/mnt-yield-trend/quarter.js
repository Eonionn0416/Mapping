import {parseQuarterWorkbook,quarterlyYield,quarterlyDefects} from './quarter-core.js?v=20261214';
import {yieldAxis,yieldReferences,referenceLines,yieldNumbers} from './yield-chart.js?v=20261211-weekly-qty';
import * as Archive from './report-archive.js?v=20261214-quarter';
import {quarterOf,rollup} from './daily-core.js?v=20261216';

export function mountQuarter({lots,dailyLots,table}) {
 const $ = id => document.getElementById(id);
 const panel = $('quarterPanel'), source = $('quarterSource'), status = $('quarterStatus');
 const upload = $('quarterFile'), download = $('quarterDownload');
 const showPpm = $('quarterDefectChart'), device = $('quarterDevice');
 const colors = ['#1399d4','#18a78e','#964ac0','#ce4a95','#d57928','#2369a8'];
 const sourceKey = 'qa-mnt-quarter-source-v2';
 let report, charts = [], loadRequest = 0, initialized = false;

 function render() {
  if (panel.hidden) return;
  for (const chart of charts) chart.destroy();
  charts = [];
  const query = device.value.trim().toUpperCase();
  const matches = row => !query || [row.device,row.pk,row.lead].some(value => String(value ?? '').toUpperCase().includes(query));
  const useDaily = source.value==='daily';
  const daily = useDaily ? rollup(dailyLots().filter(matches),quarterOf) : [];
  const totals = useDaily ? daily : quarterlyYield(lots(), report?.yields || [], matches);
  const rates = totals.map(row => row.yield);
  const baselines = yieldReferences(totals.length).filter(row => row.referenceValue === 99.9);
  $('quarterYieldChart').hidden = !totals.length;
  $('quarterYieldTable').innerHTML = totals.length ? table(['Quarter','Assy In Qty','Assy Out Qty','Assy Yield %'],totals.map(r=>[r.period,r.input,r.output,r.yield])) : '해당 조건의 Assy 수량이 없습니다.';
  if (totals.length) charts.push(new Chart($('quarterYieldCanvas'), {
   type:'bar',data:{labels:totals.map(r=>r.period),datasets:[
    ...['input','output'].map((field,i)=>({label:i?'Assy Out Qty':'Assy In Qty',data:totals.map(r=>r[field]),yAxisID:'qty',backgroundColor:colors[i],order:2,maxBarThickness:38})),
    {type:'line',label:'Assy Yield %',data:rates,yAxisID:'y',borderColor:'#783ec3',backgroundColor:'#783ec3',order:0,showYieldValue:true,pointRadius:4},
    ...baselines
   ]},plugins:[referenceLines,yieldNumbers(value=>value.toFixed(2))],options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}},scales:{y:yieldAxis(rates),qty:{position:'right',beginAtZero:true,title:{display:true,text:'Qty'},grid:{drawOnChartArea:false}}}}
  }));

  const dailyModes = [...new Set(daily.flatMap(row=>Object.keys(row.defects)))];
  const defects = useDaily ? daily.flatMap(row=>row.defectInput?dailyModes.map(mode=>({
   period:row.period,mode,ppm:(row.defects[mode]||0)/row.defectInput*1e6
  })).concat({period:row.period,mode:'전체 DPPM',ppm:row.ppm}):[]) : quarterlyDefects(report?.defects || [],matches);
  const valid = defects.filter(row=>row.ppm!=null);
  const periods = [...new Set(valid.map(r=>r.period))].sort();
  const modes = [...new Map(valid.map(row=>[row.mode.toUpperCase(),row.mode])).values()];
  const values = new Map(valid.map(r=>[JSON.stringify([r.period,r.mode.toUpperCase()]),r.ppm]));
  const ppm = (period,mode) => values.get(JSON.stringify([period,mode.toUpperCase()])) ?? null;
  showPpm.hidden = !valid.length;
  if (valid.length) {
   showPpm.style.minWidth = Math.max(0,modes.length * Math.max(88,periods.length * 18))+'px';
   charts.push(new Chart($('quarterDefectCanvas'),{
    type:'bar',data:{labels:modes,datasets:periods.map((period,i)=>({label:period,data:modes.map(mode=>ppm(period,mode)),backgroundColor:colors[i%colors.length],maxBarThickness:32}))},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}},scales:{y:{beginAtZero:true,title:{display:true,text:'PPM'}},x:{ticks:{autoSkip:false}}}}
   }));
  }
  $('quarterDefectTable').innerHTML = valid.length ? table(['Defect Mode',...periods],modes.map(mode=>[mode,...periods.map(period=>ppm(period,mode))])) : '표시할 PPM이 없습니다. Defect Mode 원본을 첨부하세요.';
  $('quarterCoverage').textContent = (useDaily?'Daily Yield · In은 Issue Date, Out·Yield·DPPM은 S31 Out Date 기준':report?.yields.length?'첨부 보고서 기준':'Weekly_CUST 보고서의 NOTE 날짜 기준')+' · 보유 기간 내 실적'+(defects.some(row=>row.ppm==null)?' · 투입 수량이 없는 복수 PPM 기록 제외':'');
 }

 async function refresh(name = source.value) {
  const names = (await Archive.listQuarter()).sort().reverse();
  source.replaceChildren(new Option('Daily Yield 이력','daily'),new Option('Weekly_CUST 이력',''),...names.map(file=>new Option(file,file)));
  if (['daily','',...names].includes(name)) source.value = name;
 }

 async function load() {
  const request = ++loadRequest;
  const name = source.value;
  const stored = name && name!=='daily' ? await Archive.getQuarter(name) : null;
  if (request !== loadRequest) return;
  report = stored?.parsed;
  download.disabled = !stored?.buffer;
  try { localStorage.setItem(sourceKey,name); } catch {}
  render();
 }

 async function show() {
  render();
  if (initialized) return;
  try {
   let previous = 'daily';
   try { previous = localStorage.getItem(sourceKey) ?? (localStorage.getItem('qa-mnt-quarter-source') || 'daily'); } catch {}
   await refresh(previous);
   await load();
   initialized = true;
  } catch(error) { status.textContent = '원본 목록 조회 실패 · '+error.message; }
 }

 upload.onchange = async () => {
  const file = upload.files[0];
  if (!file) return;
  upload.disabled = true;
  try {
   const buffer = await file.arrayBuffer();
   const parsed = parseQuarterWorkbook(XLSX.read(buffer,{type:'array'}),XLSX);
   await Archive.keepQuarter({name:file.name,type:file.type,buffer,parsed});
   await refresh(file.name);
   await load();
   status.textContent = file.name+' · 원본 및 집계 저장 완료';
  } catch(error) { status.textContent = '첨부 실패 · '+error.message; }
  finally { upload.disabled = false; upload.value = ''; }
 };
 source.onchange = () => load().catch(error=>{status.textContent = '원본 읽기 실패 · '+error.message;});
 device.oninput = render;
 download.onclick = async () => {
  try {
   const saved = await Archive.getQuarter(source.value);
   if (saved?.buffer) Archive.download(saved.name,saved.buffer,saved.type);
  } catch(error) { status.textContent = '원본 다운로드 실패 · '+error.message; }
 };
 return {show,render};
}
