import {beta,describe} from '../../shared/equipment-core.js?v=120';
import {latestLots,dailyYield,specBounds,lotAliases} from './nbm-core.js?v=20261203-lot-commonality';
const colors=['#1878b7','#8a35b5','#de6c24','#168775','#cf386a'];
const fmt=v=>v==null?'—':typeof v==='number'?v.toLocaleString(undefined,{maximumFractionDigits:4}):v;
const make=(tag,parent,value)=>{const e=document.createElement(tag);if(value!=null)e.textContent=value;parent.append(e);return e;};
export function mltComparisons(points){
 const measured=points.filter(p=>Number.isFinite(p.mlt));
 const tests=new Set(measured.map(p=>p.wo)).size;
 return new Map(measured.map(point=>{
  const peers=describe(measured.filter(p=>p.wo!==point.wo).map(p=>p.mlt));
  if(peers.n<2||!peers.sd)return [point,null];
  const df=peers.n-1,t=(point.mlt-peers.mean)/(peers.sd*Math.sqrt(1+1/peers.n));
  const p=Math.min(1,tests*beta(df/(df+t*t),df/2,0.5));
  return [point,Number.isFinite(p)?{p,longer:point.mlt>peers.mean}:null];
 }));
}
export function processTrend(points){
 const days=new Map();
 const mark=(stamp,index)=>{
  const date=String(stamp||'').slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
  if(!days.has(date))days.set(date,{date,inQty:null,outQty:null,input:0,output:0,mlt:[],significantMlt:[],windows:[],indices:new Set()});
  const day=days.get(date);
  day.indices.add(index);
  return day;
 };
 points.forEach((p,i)=>{
  const end=mark(p.end,i);
  if(!end)return;
  if(Number.isFinite(p.input))end.inQty=(end.inQty||0)+p.input;
  if(Number.isFinite(p.output))end.outQty=(end.outQty||0)+p.output;
  if(p.input>0&&Number.isFinite(p.output)){end.input+=p.input;end.output+=p.output;}
  if(Number.isFinite(p.mlt))end.mlt.push(p.mlt);
  if(p.mltComparison?.p<.05)end.significantMlt.push(p.mlt);
  p.windows.forEach((v,j)=>{if(Number.isFinite(v))(end.windows[j]??=[]).push(v);});
 });
 const mean=values=>values.reduce((sum,v)=>sum+v,0)/values.length;
 return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(d=>{
  const avg=d.mlt.length?mean(d.mlt):null;
  return {...d,significantAvg:d.significantMlt.length?mean(d.significantMlt):null,yield:d.input?100*d.output/d.input:null,min:d.mlt.length?Math.min(...d.mlt):null,max:d.mlt.length?Math.max(...d.mlt):null,avg,std:avg===null?null:Math.sqrt(mean(d.mlt.map(v=>(v-avg)**2))),windowAvg:Array.from(d.windows,values=>values?.length?mean(values):null)};
 });
}
export function renderNBM(host,reports,{tab,query,from,to,charts,pickTable,pickChart}){
 if(tab==='lotcommon'&&!query){make('p',host,'Lot / WO#를 입력한 뒤 조회하세요.');return;}
 const lots=latestLots(reports);
 const matched=lots.filter(l=>!query||(tab==='lotcommon'?lotAliases(l.wo).includes(query):l.wo.toUpperCase().includes(query)));
 const withinPeriod=stamp=>{
  const date=String(stamp||'').slice(0,10);
  return date&&(!from||date>=from)&&(!to||date<=to);
 };
 const all=['ctq','lotcommon'].includes(tab)?matched:matched.filter(l=>withinPeriod(l.dbIn));
 const cohort=tab==='trend'?lots.flatMap(lot=>lot.processes.filter(p=>withinPeriod(p.end)).map(p=>({...p,wo:lot.wo,dbIn:lot.dbIn}))):[];
 const matchesQuery=new Set(matched.map(l=>l.wo));
 const completed=cohort.filter(p=>matchesQuery.has(p.wo));
 if(!all.length&&!completed.length){make('p',host,'조회 조건에 해당하는 NBM 보고서가 없습니다.');return;}

 const panel=title=>{const box=make('section',host);box.className='panel';make('h2',box,title);return box;};
 const modeListeners=[];
 const archive=make('details',host);make('summary',archive,'NBM 원본 보고서 다운로드');
 for(const report of reports.filter(r=>r.kind==='nbm'&&r.originalBase64)){
  const button=make('button',archive,report.name);button.type='button';button.onclick=()=>{
   const data=Uint8Array.from(atob(report.originalBase64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
   const link=document.createElement('a');link.href=url;link.download=report.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
 }
 function table(parent,headers,rows){const wrap=make('div',parent);wrap.className='scroll';const t=make('table',wrap),head=t.createTHead().insertRow(),body=t.createTBody();headers.forEach(h=>make('th',head,h));rows.forEach(row=>{const tr=body.insertRow();row.forEach(v=>make('td',tr,fmt(v)));});return t;}
 function plot(box,title,labels,sets,unit,details,headers,rows,{combined=false,yieldOnly=false,category=false,secondaryUnit='시간 (h)',processAxis=false,markedRows=[]}={}){
  make('h3',box,title);const pair=make('div',box);pair.className=processAxis?'nbm-pair nbm-process-pair':'nbm-pair';const left=make('div',pair);left.className='plot';const canvas=make('canvas',left),right=make('div',pair);
  const t=table(right,headers,rows);
  markedRows.forEach((marked,i)=>{if(marked)t.tBodies[0].rows[i].classList.add('nbm-mlt-significant');});
  const categorical=category||processAxis;
  const dates=labels.map(label=>categorical?String(label):String(label).slice(0,10)),times=dates.map(day=>Date.parse(day+'T00:00:00Z'));
  const yields=sets.filter(s=>s.yAxisID==='yield'||yieldOnly).flatMap(s=>s.data).filter(Number.isFinite);
  const yieldScale={position:'left',min:yields.length?Math.min(...yields)===100?99.99:Math.min(...yields):0,max:100,title:{display:true,text:'Yield %'},ticks:{callback:v=>fmt(v)+'%'}};
  const scales=combined?{yield:yieldScale,time:{position:'right',title:{display:true,text:secondaryUnit},grid:{drawOnChartArea:false}}}: {y:yieldOnly?yieldScale:{title:{display:true,text:unit}}};
  if(processAxis){
   scales.qty={position:'left',beginAtZero:true,title:{display:true,text:'Qty'},grid:{drawOnChartArea:false}};
   scales.yield.position='right';
   scales.yield.grid={drawOnChartArea:false};
  }
  const minimum=Math.min(...times),maximum=Math.max(...times);
  scales.x={type:'linear',min:minimum===maximum?minimum-43200000:minimum,max:minimum===maximum?maximum+43200000:maximum,afterBuildTicks:scale=>{scale.ticks=[...new Set(times)].sort((a,b)=>a-b).map(value=>({value}));},ticks:{maxRotation:35,maxTicksLimit:6,callback:v=>new Date(v).toISOString().slice(0,10)},title:{display:true,text:tab==='ctq'?'공정 Out date':'D/B In date'}};
  if(categorical)scales.x={type:'category',offset:processAxis,ticks:{autoSkip:true,maxRotation:processAxis?0:45},title:{display:true,text:processAxis?'Load Out date':'공정 / 불량 항목'}};
  const references={id:'nbmReferenceLines',afterDatasetsDraw(chart){const {ctx,chartArea:a}=chart;ctx.save();sets.forEach((set,j)=>{if(!set.reference||!chart.isDatasetVisible(j))return;const value=set.data.find(Number.isFinite),scale=chart.scales[set.yAxisID||'y'];if(!scale||value==null)return;const y=scale.getPixelForValue(value);ctx.strokeStyle=set.borderColor;ctx.lineWidth=2;ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(a.left,y);ctx.lineTo(a.right,y);ctx.stroke();});ctx.restore();}};
  const yieldLabels={id:'nbmYieldLabels',afterDatasetsDraw(chart){
   const {ctx,chartArea:a}=chart;
   ctx.save();ctx.font='600 11px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
   sets.forEach((set,j)=>{
    if((set.yAxisID!=='yield'&&!yieldOnly)||!chart.isDatasetVisible(j))return;
    chart.getDatasetMeta(j).data.forEach((point,i)=>{
     if(point.skip||!Number.isFinite(set.data[i]))return;
     const label=set.data[i].toFixed(2)+'%',w=ctx.measureText(label).width+10,h=17;
     const x=Math.max(a.left+w/2,Math.min(a.right-w/2,point.x));
     const y=point.y-h-7<a.top?point.y+8:point.y-h-7;
     ctx.beginPath();ctx.roundRect(x-w/2,y,w,h,4);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#ccd8e5';ctx.stroke();
     ctx.fillStyle='#183750';ctx.fillText(label,x,y+h/2);
    });
   });ctx.restore();
  }};
  const chart=new Chart(canvas,{type:'line',data:{labels:categorical?labels:undefined,datasets:sets.map((set,i)=>({...set,type:set.type||'line',data:categorical?set.data:set.data.map((value,index)=>({x:times[index],y:value})),borderColor:set.borderColor||colors[i%colors.length],backgroundColor:set.borderColor||colors[i%colors.length],borderWidth:2,pointRadius:set.pointRadius??4,spanGaps:set.spanGaps??false,tension:0}))},plugins:processAxis||yieldOnly?[references,yieldLabels]:[references],options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'nearest',intersect:false},plugins:{legend:{position:'bottom'},tooltip:{callbacks:{title:items=>items.length?dates[items[0].dataIndex]:'',afterLabel:ctx=>sets[ctx.datasetIndex].significantCounts?.[ctx.dataIndex]?sets[ctx.datasetIndex].significantCounts[ctx.dataIndex]+' Lot · MLT 평균':''}}},scales}});charts.push(chart);
  const selectable=(i,j)=>!sets[j].reference&&Number.isFinite(sets[j].data[i]);
  const control=pickChart(chart,keys=>{
   const selectedDates=new Set(keys.map(([i])=>dates[i]));
   selection.selectWhere(i=>details(i).some(k=>selectedDates.has(dates[k])));
   control.selectWhere((i,j)=>selectable(i,j)&&selectedDates.has(dates[i]));
  },{dragSelection:true,isSelectable:selectable});
  const selection=pickTable(t,{onSelect:indices=>{const chosen=new Set(indices.flatMap(details));control.selectWhere(i=>chosen.has(i));}});
  if(combined){
   modeListeners.push(mode=>{chart.data.datasets.forEach((set,i)=>{set.hidden=sets[i].yAxisID==='qty'?false:mode===0?sets[i].yAxisID!=='yield':mode===1?sets[i].yAxisID==='yield':false;});chart.options.scales.yield.display=mode!==1;chart.options.scales.time.display=mode!==0;control.selectWhere(()=>false);selection.selectWhere(()=>false);chart.update();});
  }
 }
 if(tab==='lotcommon'){
  for(const lot of all){
   const box=panel('Lot Commonality · '+lot.wo),test=lot.processes.find(p=>p.process==='F/T');
   make('p',box,'D/B In: '+lot.dbIn+' · 보고일: '+lot.reportDate+' · '+lot.source);
   table(box,['Bump Yield %','Assy Yield %','FT Yield %'],[['원본 미제공',lot.totalYield,test?.yield]]);
   let split=lot.processes.findIndex(p=>p.process==='T/Q');if(split<0)split=lot.processes.findIndex(p=>p.process==='F/T');if(split<0)split=lot.processes.length;
   for(const [title,processes] of [['Assy 공정별 Yield / Defect PPM',lot.processes.slice(0,split)],['Test 공정별 Yield / Defect PPM',lot.processes.slice(split)]]){
    if(!processes.length)continue;
    const ppm=p=>p.input>0&&p.output!==null?Math.max(0,p.input-p.output)/p.input*1e6:null;
    plot(box,title,processes.map(p=>p.process),[{label:'Yield %',yAxisID:'yield',data:processes.map(p=>p.yield)},{label:'Defect PPM (In − Out)',yAxisID:'time',data:processes.map(ppm)}],'Defect PPM',i=>[i],['Process','설명','In Qty','Out Qty','Yield %','Defect Qty','Defect PPM','Load In','Load Out'],processes.map(p=>[p.process,p.label,p.input,p.output,p.yield,p.input!==null&&p.output!==null?Math.max(0,p.input-p.output):null,ppm(p),p.start,p.end]),{combined:true,category:true,secondaryUnit:'Defect PPM'});
   }
   const defects=new Map();for(const defect of lot.defects)defects.set(defect.name,(defects.get(defect.name)||0)+defect.dppm);
   const sorted=[...defects].sort((a,b)=>b[1]-a[1]);
   if(sorted.length)plot(box,'Assy Defect Pareto · 보고 Top 3',sorted.map(d=>d[0]),[{type:'bar',label:'Defect DPPM',data:sorted.map(d=>d[1])}],'DPPM',i=>[i],['Defect','DPPM'],sorted,{category:true});
   make('p',box,'공정별 Defect PPM은 (In Qty − Out Qty) / In Qty × 1,000,000입니다. Bump 및 공정별 세부 불량 모드는 원본에 제공된 경우만 표시합니다.');
  }return;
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
     if(points.some(r=>specBounds(r.spec)?.[key]!=null))sets.push({label,borderColor:'#c34c42',borderDash:[5,4],pointRadius:0,reference:true,data:points.map(r=>specBounds(r.spec)?.[key]??null)});
    }
    if(kind==='CPK'&&Math.min(...points.flatMap(r=>r.values))<=5)for(const value of [1.33,1.67,2])sets.push({label:'CPK '+value,borderColor:value===1.33?'#cc4141':value===1.67?'#db8c17':'#168775',borderDash:[5,4],pointRadius:0,reference:true,data:points.map(()=>value)});
    plot(card,name+' · '+kind,points.map(r=>r.out.replace('T',' ')),sets,kind,i=>[i],['Out time','WO#','Process','Spec','Actual','분류'],points.map(r=>[r.out,r.wo,r.process,r.spec,r.actualRaw,r.values.map(v=>v+' → '+r.kind).join(' / ')]));
   }
   if(!rows.some(r=>r.out&&r.values.length))table(card,['WO#','Process','Out time','Spec','Actual'],rows.map(r=>[r.wo,r.process,r.out,r.spec,r.actualRaw||'미기재']));
  }return;
 }
 const switchBox=make('div',host);switchBox.className='panel';make('strong',switchBox,'공정 Trend 표시 ');
 const toggle=make('button',switchBox,'All');toggle.type='button';toggle.setAttribute('aria-label','공정 차트 표시: Yield / MLT / All');let mode=2;
 toggle.onclick=()=>{mode=(mode+1)%3;toggle.textContent=['Yield','MLT','All'][mode];modeListeners.forEach(setMode=>setMode(mode));};
 make('span',switchBox,' · 클릭할 때마다 Yield → MLT(Window Time 포함) → All 전환');
 const day=dailyYield(all),trend=panel('NBM · D/B In date 기준 Assy / Test Yield Trend');
 const rankings=new Map();for(const d of day)for(const [name,value] of d.defects)rankings.set(name,(rankings.get(name)||0)+value);
 const top=[...rankings].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name])=>name);
 plot(trend,'Total Assy Yield',day.map(d=>d.day),[{label:'Total Assy Yield %',data:day.map(d=>d.yield)}],'Yield %',i=>[i],['D/B In date','Input Qty','Total Assy Yield %'],day.map(d=>[d.day,d.input,d.yield]),{yieldOnly:true});
 const testDays=new Map();for(const lot of all){const test=lot.processes.find(p=>p.process==='F/T');if(!lot.dbIn||!(test?.input>0)||test.output===null)continue;const date=lot.dbIn.slice(0,10);if(!testDays.has(date))testDays.set(date,{date,input:0,output:0});const d=testDays.get(date);d.input+=test.input;d.output+=test.output;}
 const tests=[...testDays.values()].sort((a,b)=>a.date.localeCompare(b.date));
 if(tests.length)plot(trend,'Test Yield',tests.map(d=>d.date),[{label:'Test Yield %',borderColor:'#cf386a',data:tests.map(d=>100*d.output/d.input)}],'Yield %',i=>[i],['D/B In date','Test In Qty','Test Out Qty','Test Yield %'],tests.map(d=>[d.date,d.input,d.output,100*d.output/d.input]),{yieldOnly:true});
 plot(trend,'Top 3 Defect DPPM',day.map(d=>d.day),top.map(name=>({label:name,data:day.map(d=>(d.defects.get(name)||0)/d.input)})),'DPPM',i=>[i],['D/B In date',...top],day.map(d=>[d.day,...top.map(name=>(d.defects.get(name)||0)/d.input)]));
 make('p',trend,'불량은 보고서에 제공된 Top Three 항목 기준입니다. 동일 불량명은 합산하며 DPPM은 D/B 투입 수량으로 가중 집계합니다.');
 const totals=panel('WO별 TTL Yield · Assy / Test');
 table(totals,['WO#','D/B In','Total Assy Yield %','Test In','Test Out','Test Yield %','최종 공정','TTL Yield %'],all.map(l=>{const test=l.processes.find(p=>p.process==='F/T'),last=[...l.processes].reverse().find(p=>p.output!==null);return [l.wo,l.dbIn,l.totalYield,test?.input,test?.output,test?.yield,last?.process,l.input>0&&last?.output!=null?100*last.output/l.input:null];}));
 const processes=new Map();
 for(const point of cohort){
  if(!processes.has(point.process))processes.set(point.process,[]);
  processes.get(point.process).push(point);
 }

 for(const [name,records] of processes){
  const comparisons=mltComparisons(records);
  const points=records.filter(p=>matchesQuery.has(p.wo)).map(p=>({...p,mltComparison:comparisons.get(p)}))
   .sort((a,b)=>a.end.localeCompare(b.end)||a.wo.localeCompare(b.wo));
  if(!points.length)continue;
  const box=panel(name+' · '+points[0].label);
  make('p',box,'MLT 유의 · 조회 기간 내 동일 공정의 다른 완료 Lot과 양방향 비교 · 보정 p < 0.05');
  const trend=processTrend(points),indices=points.map((_,i)=>trend.flatMap((day,j)=>day.indices.has(i)?[j]:[]));
  const count=Math.max(0,...trend.map(d=>d.windowAvg.length));
  const sets=[
   {type:'bar',label:'In Total',yAxisID:'qty',borderColor:'#4e9fc8',maxBarThickness:32,categoryPercentage:0.72,barPercentage:0.85,order:2,data:trend.map(d=>d.inQty)},
   {type:'bar',label:'Out Total',yAxisID:'qty',borderColor:'#76b99c',maxBarThickness:32,categoryPercentage:0.72,barPercentage:0.85,order:2,data:trend.map(d=>d.outQty)},
   {label:'Yield %',yAxisID:'yield',borderColor:'#13aaba',spanGaps:true,data:trend.map(d=>d.yield)},
   ...[['min','Min','#168775'],['max','Max','#cf386a'],['avg','AVG','#8a35b5'],['std','STD','#de6c24']].map(([key,label,borderColor])=>({label:'MLT '+label+' h',yAxisID:'time',borderColor,spanGaps:true,data:trend.map(d=>d[key])})),
   ...Array.from({length:count},(_,i)=>({label:'Window Time '+(i+1)+' AVG h',yAxisID:'time',spanGaps:true,data:trend.map(d=>d.windowAvg[i]??null)}))
  ];
  if(trend.some(d=>d.significantAvg!==null)){
   sets.push({label:'MLT 유의',yAxisID:'time',borderColor:'#ee7d12',pointStyle:'rectRot',pointRadius:7,pointHoverRadius:9,spanGaps:true,data:trend.map(d=>d.significantAvg),significantCounts:trend.map(d=>d.significantMlt.length)});
  }
  plot(box,'In / Out · Yield · MLT / Window Time',trend.map(d=>d.date),sets,'시간 (h)',i=>indices[i],['WO#','D/B In','Load In','Load Out','In Qty','Out Qty','Yield %','Defect Qty','MLT h','MLT 보정 p','Window Time h'],points.map(p=>[p.wo,p.dbIn,p.start,p.end,p.input,p.output,p.yield,p.input!==null&&p.output!==null?Math.max(0,p.input-p.output):null,p.mlt,p.mltComparison?
   (p.mltComparison.p<.0001?'<0.0001':p.mltComparison.p.toFixed(4))+(p.mltComparison.p<.05?(p.mltComparison.longer?' · 오래 걸림':' · 미리 나옴'):''):null,p.windowRaw]),{combined:true,processAxis:true,markedRows:points.map(p=>p.mltComparison?.p<.05)});

 }
 const specs=panel('Window Time Spec');table(specs,['Process','From','To','Spec'],reports.filter(r=>r.kind==='nbm').sort((a,b)=>b.date.localeCompare(a.date))[0]?.windowSpecs||[]);
}
