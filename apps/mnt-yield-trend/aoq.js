import {parseAOQ,aoqDetails} from './aoq-core.js?v=20261214';
import {pickChart,pickTable} from '../../shared/trend-selection.js?v=20261202-mnt';
import {history,publish} from '../../shared/report-history.js';

const collection = 'mntAOQReports';
const palette = ['#187bbb','#4c9c72','#8057b8','#d07a34','#b14376','#329bb0'];

export function mountAOQ({lots,table}) {
 const $=id=>document.getElementById(id),panel=$('aoqPanel'),host=$('aoqRows'),status=$('aoqStatus');
 let reports=[],chart,loaded=false,loading,busy=false;

 function render() {
  if (panel.hidden) return;
  chart?.destroy();
  chart = null;
  const search = $('aoqDevice').value.trim().toUpperCase();
  const rows = aoqDetails(lots(),reports).filter(row=>[row.device,row.lot,row.run,row.pk,row.lead].some(v=>String(v??'').toUpperCase().includes(search)));
  const weeks = [...new Map(rows.map(row=>[row.start,row.end]))];
  const series = [...new Set(rows.map(row=>row.series))];
  const bin = new Map();
  for (const row of rows) {
   const key = JSON.stringify([row.start,row.series]);
   bin.set(key,(bin.get(key)||0)+row.qty);
  }
  const chartBox=$('aoqChart');
  chartBox.hidden=!rows.length;
  $('aoqNote').textContent = rows.some(row=>row.series==='Assembly Out Qty')
   ? '주차는 월~일 기준입니다. AOQ는 검사별 Total Qty tested를 표시합니다.'
   : 'Weekly의 Assembly Out Qty 열이 비어 있어 EVI Out Qty를 표시합니다. AOQ는 검사별 Total Qty tested입니다.';
  if(!rows.length){host.textContent='해당 조건의 Lot 기록이 없습니다.';return;}
  let selection;
  const matches = (row,i,j) => row.start===weeks[i][0] && row.series===series[j];
  function draw(keys=[]) {
   const visible=keys.length?rows.filter(row=>keys.some(([i,j])=>matches(row,i,j))):rows;
   host.innerHTML=table(['Week','구분 / 검사','Device','PKG','LD','Lot','Customer Run','Qty','Sample','Rejected'],visible.map(row=>[
    row.start+' ~ '+row.end,row.tested==null?row.series:'AOQ · '+row.series,row.device,row.pk,row.lead,row.lot,row.run,row.qty,row.sample,row.rejected
   ]));
   pickTable(host.querySelector('table'),{onSelect(indices){
    const picked=indices.map(i=>visible[i]);
    selection.selectWhere((i,j)=>picked.some(row=>matches(row,i,j)));
    if(!indices.length){draw();host.querySelector('table')?.focus({preventScroll:true});}
   }});
  }
  chart=new Chart($('aoqCanvas'),{
   type:'bar',data:{labels:weeks.map(([start,end])=>[start,'~ '+end]),datasets:series.map((name,i)=>({
    label:rows.some(row=>row.series===name&&row.tested!=null)?'AOQ · '+name:name,
    data:weeks.map(([start])=>bin.get(JSON.stringify([start,name]))??null),backgroundColor:palette[i%palette.length],maxBarThickness:42
   }))},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}},scales:{y:{beginAtZero:true,title:{display:true,text:'Qty'}}}}
  });
  selection=pickChart(chart,keys=>draw(keys),{dragSelection:true});
  draw();
 }

 async function load() {
  if (loading) return loading;
  status.textContent='AOQ 보고서 조회 중…';
  loading=history(collection).then(records=>{
   reports=records;
   loaded=true;
   status.textContent=reports.length ? reports.length+'개 AOQ 보고서' : '등록된 AOQ 보고서가 없습니다.';
   render();
  }).catch(error=>{status.textContent='AOQ 조회 실패 · '+error.message;}).finally(()=>{loading=null;});
  return loading;
 }

 async function ingest(file,item) {
  if(busy)throw Error('AOQ 가져오기 중입니다.');
  busy=true;
  try {
   const workbook=XLSX.read(await file.arrayBuffer(),{type:'array',raw:true});
   const matrix=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1,defval:'',raw:false});
   const report={...parseAOQ(matrix,file.name),receivedAt:item?.receivedAt||new Date().toISOString()};
   await publish(collection,report.filename,report);
   reports=reports.filter(previous=>previous.filename!==report.filename).concat(report);
   status.textContent=file.name+' · '+report.rows.length+'개 AOQ Lot 저장 완료';
   render();
   return report;
  } finally {busy=false;}
 }

 $('aoqDevice').oninput=render;
 return {ingest,load,render,show(){render();if(!loaded)load();},ready:()=>!busy};
}
