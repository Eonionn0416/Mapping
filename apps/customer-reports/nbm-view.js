import {latestLots,dailyYield,specBounds} from './nbm-core.js?v=20261203-nbm';
const colors=['#1878b7','#8a35b5','#de6c24','#168775','#cf386a'];
const fmt=v=>v==null?'—':typeof v==='number'?v.toLocaleString(undefined,{maximumFractionDigits:4}):v;
const make=(tag,parent,value)=>{const e=document.createElement(tag);if(value!=null)e.textContent=value;parent.append(e);return e;};
export function renderNBM(host,reports,{tab,query,from,to,charts,pickTable,pickChart}){
 const all=latestLots(reports).filter(l=>(!query||l.wo.toUpperCase().includes(query))&&(tab==='ctq'||((!from||l.dbIn.slice(0,10)>=from)&&(!to||l.dbIn.slice(0,10)<=to))));
 if(!all.length){make('p',host,'조회 조건에 해당하는 NBM 보고서가 없습니다.');return;}
 const panel=title=>{const box=make('section',host);box.className='panel';make('h2',box,title);return box;};
 const archive=make('details',host);make('summary',archive,'NBM 원본 보고서 다운로드');
 for(const report of reports.filter(r=>r.kind==='nbm'&&r.originalBase64)){
  const button=make('button',archive,report.name);button.type='button';button.onclick=()=>{
   const data=Uint8Array.from(atob(report.originalBase64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
   const link=document.createElement('a');link.href=url;link.download=report.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
 }
 function table(parent,headers,rows){const wrap=make('div',parent);wrap.className='scroll';const t=make('table',wrap),head=t.createTHead().insertRow(),body=t.createTBody();headers.forEach(h=>make('th',head,h));rows.forEach(row=>{const tr=body.insertRow();row.forEach(v=>make('td',tr,fmt(v)));});return t;}
 function plot(box,title,labels,sets,unit,details,headers,rows){
  make('h3',box,title);const pair=make('div',box);pair.className='nbm-pair';const left=make('div',pair);left.className='plot';const canvas=make('canvas',left),right=make('div',pair);
  const t=table(right,headers,rows);
  const chart=new Chart(canvas,{type:'line',data:{labels,datasets:sets.map((set,i)=>({...set,borderColor:set.borderColor||colors[i%colors.length],backgroundColor:set.borderColor||colors[i%colors.length],borderWidth:2,pointRadius:set.pointRadius??4,spanGaps:false,tension:0}))},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}},scales:{y:{title:{display:true,text:unit}},x:{ticks:{maxRotation:35}}}}});charts.push(chart);
  const control=pickChart(chart,keys=>{const indices=new Set(keys.map(([i])=>i));selection.selectWhere(i=>!indices.size?false:details(i).some(k=>indices.has(k)));},{dragSelection:true});
  const selection=pickTable(t,{onSelect:indices=>{const chosen=new Set(indices.flatMap(details));control.selectWhere(i=>chosen.has(i));}});
 }
 if(tab==='ctq'){
  const box=panel('CTQ · 공정 Out time 기준');make('p',box,'원본 글자색 기준: 파란색 CPK · 초록색 AVG. 원본 값을 표시하며 Cpk를 재계산하지 않습니다.');
  const groups=new Map();for(const lot of all)for(const item of lot.ctq){if((from&&item.out.slice(0,10)<from)||(to&&item.out.slice(0,10)>to))continue;if(!groups.has(item.item))groups.set(item.item,[]);groups.get(item.item).push({...item,wo:lot.wo});}
  for(const [name,items] of groups){
   const rows=items.sort((a,b)=>a.out.localeCompare(b.out)||a.wo.localeCompare(b.wo));const card=make('section',box);card.className='nbm-item';make('h3',card,name+' · '+rows[0].process);make('p',card,'Spec: '+[...new Set(rows.map(r=>r.spec))].join(' | '));
   for(const kind of ['AVG','CPK','미분류']){
    const points=rows.filter(r=>r.out&&r.values.some(v=>r.kind===kind));if(!points.length)continue;
    const count=Math.max(...points.map(p=>p.values.length));
    const sets=Array.from({length:count},(_,i)=>({label:kind+' '+(i+1),borderColor:kind==='AVG'?'#198b43':'#1569cf',data:points.map(r=>r.values[i]!=null&&r.kind===kind?r.values[i]:null)}));
    if(kind==='AVG')for(const [key,label] of [['low','Spec LSL'],['high','Spec USL']]){
     if(points.some(r=>specBounds(r.spec)?.[key]!=null))sets.push({label,borderColor:'#c34c42',borderDash:[5,4],pointRadius:0,data:points.map(r=>specBounds(r.spec)?.[key]??null)});
    }
    plot(card,name+' · '+kind,points.map(r=>r.out.replace('T',' ')),sets,kind,i=>[i],['Out time','WO#','Process','Spec','Actual','분류'],points.map(r=>[r.out,r.wo,r.process,r.spec,r.actualRaw,r.values.map(v=>v+' → '+r.kind).join(' / ')]));
   }
   if(!rows.some(r=>r.out&&r.values.length))table(card,['WO#','Process','Out time','Spec','Actual'],rows.map(r=>[r.wo,r.process,r.out,r.spec,r.actualRaw||'미기재']));
  }return;
 }
 const day=dailyYield(all),trend=panel('NBM · D/B In date 기준 Yield Trend');
 const rankings=new Map();for(const d of day)for(const [name,value] of d.defects)rankings.set(name,(rankings.get(name)||0)+value);
 const top=[...rankings].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name])=>name);
 plot(trend,'Total Assy Yield',day.map(d=>d.day),[{label:'Total Assy Yield %',data:day.map(d=>d.yield)}],'Yield %',i=>[i],['D/B In date','Input Qty','Total Assy Yield %'],day.map(d=>[d.day,d.input,d.yield]));
 plot(trend,'Top 3 Defect DPPM',day.map(d=>d.day),top.map(name=>({label:name,data:day.map(d=>(d.defects.get(name)||0)/d.input)})),'DPPM',i=>[i],['D/B In date',...top],day.map(d=>[d.day,...top.map(name=>(d.defects.get(name)||0)/d.input)]));
 make('p',trend,'불량은 보고서에 제공된 Top Three 항목 기준입니다. 동일 불량명은 합산하며 DPPM은 D/B 투입 수량으로 가중 집계합니다.');
 const totals=panel('WO별 TTL Yield · Assy / Test');
 table(totals,['WO#','D/B In','Total Assy Yield %','Test In','Test Out','Test Yield %','최종 공정','TTL Yield %'],all.map(l=>{const test=l.processes.find(p=>p.process==='F/T'),last=[...l.processes].reverse().find(p=>p.output!==null);return [l.wo,l.dbIn,l.totalYield,test?.input,test?.output,test?.yield,last?.process,l.input>0&&last?.output!=null?100*last.output/l.input:null];}));
 const processes=new Map();for(const lot of all)for(const p of lot.processes){if(!processes.has(p.process))processes.set(p.process,[]);processes.get(p.process).push({...p,wo:lot.wo,dbIn:lot.dbIn});}
 for(const [name,records] of processes){
  const points=records.filter(p=>p.start).sort((a,b)=>a.dbIn.localeCompare(b.dbIn)||a.wo.localeCompare(b.wo));if(!points.length)continue;
  const box=panel(name+' · '+points[0].label);
  const labels=points.map(p=>p.dbIn.slice(0,10)+' · '+p.wo);
  plot(box,'WO별 In / Out / Yield',labels,[{label:'Yield %',data:points.map(p=>p.yield)}],'Yield %',i=>[i],['WO#','D/B In','Load In','Load Out','In Qty','Out Qty','Yield %','Defect Qty'],points.map(p=>[p.wo,p.dbIn,p.start,p.end,p.input,p.output,p.yield,p.input!==null&&p.output!==null?Math.max(0,p.input-p.output):null]));
  const count=Math.max(0,...points.map(p=>p.windows.length));
  plot(box,'MLT / Window Time Trend',labels,[{label:'MLT h (Load Out − Load In)',data:points.map(p=>p.mlt)},...Array.from({length:count},(_,i)=>({label:'Window Time '+(i+1)+' h',data:points.map(p=>p.windows[i]??null)}))],'시간 (h)',i=>[i],['WO#','D/B In','MLT h','보고 MLT h','Window Time h'],points.map(p=>[p.wo,p.dbIn,p.mlt,p.reportedMlt,p.windowRaw]));
 }
 const specs=panel('Window Time Spec');table(specs,['Process','From','To','Spec'],reports.filter(r=>r.kind==='nbm').sort((a,b)=>b.date.localeCompare(a.date))[0]?.windowSpecs||[]);
}
