import {pickChart,pickTable} from '../../shared/trend-selection.js?v=20261202-mnt';
import {week} from './core.js?v=102';
import {lotKey,dailyPpm,rollup} from './daily-core.js?v=20261216';
import {yieldAxis,yieldNumbers} from './yield-chart.js?v=20261211-weekly-qty';

const palette = ['#168acf','#15b6bd','#8051ba'];
const toWeek = date => week(date).start;
const detailHeaders = ['Cust Device','Sub Lot','Run No','Issue Date','S31 Out Date','In Qty','Out Qty','Defect mode / Qty','Yield %','DPPM'];
export function dailyLotTable(rows,table,weekly=false) {
 return rows.length ? table(weekly?['Week (목~수)',...detailHeaders]:detailHeaders,rows.map(row=>[
  ...(weekly?[week(row.date).start+' ~ '+week(row.date).end]:[]),
  row.device,row.lot,row.run,row.inputDate,row.outputDate,row.input,row.output,
  Object.entries(row.defects).sort((a,b)=>b[1]-a[1]).map(([mode,count])=>mode+': '+count).join(' / ') || '—',
  row.rates.assy,dailyPpm(row)
 ])) : '해당 Lot 기록이 없습니다.';
}

export function mountDaily({lots,table,fmt,from,to}) {
 const $ = id => document.getElementById(id), device = $('dailyDevice'), panel = $('dailyPanel');
 const host = $('dailyRows'), label = $('dailyPeriod');
 $('dailyFrom').value = from;
 $('dailyTo').value = to;
 let charts = [], mode = 'daily';

 function render() {
  if (panel.hidden) return;
  charts.forEach(chart=>chart.destroy());
  charts = [];
  const rows = lots();
  const devices = [...new Set(rows.map(row=>row.device))].sort();
  const previous = device.value;
  device.replaceChildren(new Option('All',''),...devices.map(value=>new Option(value,value)));
  if (devices.includes(previous)) device.value = previous;
  const byWeek = mode === 'weekly';
  label.textContent = byWeek?'Weekly Trend':'Daily Trend';
  const selected = rows.filter(row=>!device.value||row.device===device.value);
  const periods = rollup(selected,byWeek?toWeek:date=>date,$('dailyFrom').value,$('dailyTo').value||undefined);
  $('dailyCharts').hidden = !periods.length;
  const byPeriod = periods.map(row=>row.lots);
  const displayed = new Set(byPeriod.flatMap(lots=>[...lots]));
  const latest = selected.filter(row=>displayed.has(row));
  const totals = new Map();
  for (const period of periods) for (const [name,count] of Object.entries(period.defects)) totals.set(name,(totals.get(name)||0)+count);
  const top = [...totals].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name])=>name);
  const labels = periods.map(row=>byWeek?[row.period,'~ '+week(row.period).end]:row.period);
  const rates = periods.map(row=>row.yield);
  const controls = [];

  function details(visible = latest) {
   host.innerHTML = dailyLotTable(visible,table);
   if (!visible.length) return;
   pickTable(host.querySelector('table'),{onSelect(indices){
    const picked = indices.map(index=>visible[index]);
    controls.forEach(control=>control.selectWhere(i=>picked.some(row=>byPeriod[i].has(row))));
    if (!indices.length) { details(); host.querySelector('table')?.focus({preventScroll:true}); }
   }});
  }
  if (!periods.length) { details(); return; }

  const selection = index => pickChart(charts[index],keys=>{
   controls.forEach((control,i)=>{if(i!==index)control.selectWhere(()=>false);});
   const chosen = new Set(keys.flatMap(([i])=>[...byPeriod[i]]));
   details(keys.length?latest.filter(row=>chosen.has(row)):latest);
  },{dragSelection:true});
  const legend = {position:'bottom'};
  const options = {responsive:true,maintainAspectRatio:false,plugins:{legend}};
  charts.push(new Chart($('dailyQty'),{
   type:'bar',data:{labels,datasets:[
    ...['input','output'].map((field,index)=>({label:index?'Out Qty':'In Qty',data:periods.map(row=>row[field]),backgroundColor:palette[index],maxBarThickness:34,order:2})),
    {type:'line',label:'Assembly Yield %',data:rates,yAxisID:'rate',borderColor:'#8051ba',backgroundColor:'#8051ba',order:0,showYieldValue:true,spanGaps:true}
   ]},plugins:[yieldNumbers(value=>Number(value).toFixed(2))],
   options:{...options,scales:{y:{beginAtZero:true,title:{display:true,text:'Qty'}},rate:{...yieldAxis(rates),position:'right',grid:{drawOnChartArea:false}}}}
  }));
  charts.push(new Chart($('dailyDppm'),{
   type:'bar',data:{labels,datasets:[
    ...top.map((name,index)=>({label:name,data:periods.map(row=>row.defectInput?(row.defects[name]||0)/row.defectInput*1e6:null),backgroundColor:palette[index],stack:'modes',maxBarThickness:48,order:1})),
    {type:'line',label:'전체 DPPM',data:periods.map(row=>row.ppm),borderColor:'#d27b22',backgroundColor:'#d27b22',stack:'overall',order:0,spanGaps:true}
   ]},
   options:{...options,scales:{x:{stacked:true},y:{stacked:true,beginAtZero:true,title:{display:true,text:'DPPM'}}},plugins:{legend,tooltip:{callbacks:{label:ctx=>ctx.dataset.label+' · '+fmt(ctx.parsed.y)}}}}
  }));
  controls.push(selection(0),selection(1));
  details();
 }
 for (const id of ['dailyFrom','dailyTo','dailyDevice']) $(id).onchange = render;
 return {render,show(next){ mode=next; render(); }};
}
