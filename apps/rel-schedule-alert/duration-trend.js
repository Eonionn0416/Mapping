import {linkDurationSelection} from './duration-selection.js?v=20261203';
const normalized = value => String(value ?? '').normalize('NFKC').trim().toUpperCase()
  .replace(/[°·'’]/g, '').replace(/[−–]/g, '-').replace(/\s+/g, '');

function identify(item,condition,criteria='') {
  const name = normalized(item);
  const detail=normalized(condition), section=normalized(criteria);
  if (name.includes('SAT')) return ['SAT',''];
  if (/^(?:RE-?)?(?:FT|ET[12]|FUNCTION(?:AL)?TEST)(?:\(|$|\d|X)/.test(name)) return ['FT / ET / Function Test',''];
  if(name==='SHIPMENT')return ['Shipment',''];
  const stress=name.match(/^(TC|UHAST|BHAST|HTST)/)?.[1] ??
    (/^\d+(?:HRS?|HOURS?)$/.test(name)?section.match(/(?:U|B)HAST|HTST/)?.[0]:undefined);
  if(stress==='UHAST')return [stress,detail.replace(/\/?230KPA/g,'')||'130C/85%RH'];
  if(stress==='TC')return [stress,(detail.match(/TC[AB]/)||name.match(/TC[AB]/))?.[0]||(detail===''||detail==='-'||/^X\d+$/.test(detail)?'TCB':detail)];
  if(stress)return [stress,detail];
  if(name.startsWith('SOAK'))return ['Soak',(detail+' '+name).match(/MSL\d[A-Z]?/)?.[0]??detail];
  if(name.startsWith('REFLOW'))return ['Reflow',(detail+' '+name).match(/\d+C/)?.[0]??detail];
  if(/^(?:RE)?BAKE/.test(name))return [name.startsWith('RE')?'Rebake':'Bake',(detail+' '+name).match(/\d+C/)?.[0]??detail];
  return [String(item).trim(),detail];
}
export const durationKey=(item,condition,criteria)=>JSON.stringify(identify(item,condition,criteria));
export function durationBasis(item,condition,criteria){
  const [kind]=identify(item,condition,criteria);
  return ['SAT','Shipment'].includes(kind)?'actual':kind==='FT / ET / Function Test'||normalized(item)==='FT/ET/FUNCTIONTEST'?'qty':'exposure';
}
function criteriaLabel(value) {
  const key=normalized(value);
  if(key.startsWith('HTST'))return 'HTST';
  if(/^(MSL3|PRECON)/.test(key))return 'MSL3 / Precon';
  if(/^(TCT|TCWITH|TCW\/|THERMALCYCLE)/.test(key))return 'TCT / Thermal Cycle';
  if(key.startsWith('UHAST'))return 'UHAST';
  return String(value||'Criteria 미기재').trim();
}
const criteriaKey=value=>normalized(criteriaLabel(value));
const groupCriteria=(item,condition,criteria)=>{
  const [kind]=identify(item,condition,criteria);
  return ['SAT','Shipment','FT / ET / Function Test'].includes(kind)?kind:criteriaLabel(criteria);
};
export function exposure(item,condition,criteria){
  const [kind]=identify(item,condition,criteria);
  const name=normalized(item), detail=normalized(condition);
  const unit=['TC','Reflow'].includes(kind)?'cycle':['UHAST','BHAST','HTST','Soak','Bake','Rebake'].includes(kind)?'hr':'';
  if(!unit)return {unit,interval:1};
  const match=unit==='cycle'
    ? name.match(/^TC(\d+)/)??detail.match(/(\d+)(?:CYCLES?|X)(?!\d)/)??detail.match(/^X(\d+)$/)
    : ['UHAST','BHAST','HTST'].includes(kind)?name.match(/(?:UHAST|BHAST|HTST)?(\d+)(?:HRS?|HOURS?|$)/)
      :(detail+' '+name).match(/(\d+(?:\.\d+)?)(?:HRS?|HOURS?)/);
  return {unit,interval:match?Number(match[1]):null};
}

const numeric = value => value == null || String(value).trim() === '' ? null : Number(value);
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const format = value => Number.isFinite(value) ? value.toLocaleString('en-US', {maximumFractionDigits: 2}) : '—';

export function durationGroups(rows, customerOf, isComplete) {
  const plans = new Map();
  for (const row of rows) {
    const key = JSON.stringify([customerOf(row),row.sourceFileName,row.sheetName,row.relNo]);
    if (!plans.has(key)) plans.set(key,[]);
    plans.get(key).push(row);
  }
  const enriched = [];
  for (const plan of plans.values()) {
    const ordered = [...plan].sort((a,b)=>(a.rowNumber??0)-(b.rowNumber??0));
    let current = [];
    const sections = [];
    for (const row of ordered) {
      if (!current.length || current[0].criteria!==row.criteria) sections.push(current=[]);
      current.push(row);
    }
    for (const section of sections) {
      let segment = [], previous = new Map();
      const segments = [];
      for (const row of section) {
        const kind=identify(row.relItem,row.condition,row.criteria)[0];
        const amount=exposure(row.relItem,row.condition,row.criteria);
        const readout = /^(?:TC|UHAST|HTST|BHAST)?\d/.test(normalized(row.relItem))&&['TC','UHAST','HTST','BHAST'].includes(kind)&&amount.interval;
        if (!segment.length || readout) segments.push(segment=[]);
        const last=readout?(previous.get(kind)??0):0;
        const interval=readout?(amount.interval>last?amount.interval-last:null):amount.interval;
        if(readout)previous.set(kind,amount.interval);
        segment.push({row,interval,unit:amount.unit,readout:Boolean(readout)});
      }
      // A leading T0 SAT belongs to the first readout when it has no test of its own.
      if(segments.length>1&&!segments[0].some(({row})=>identify(row.relItem,'')[0]==='FT / ET / Function Test')&&segments[0].every(({readout})=>!readout)){
        segments[1].unshift(...segments.shift());
      }
      for (const entries of segments) {
        const tests=entries.filter(({row})=>identify(row.relItem,'')[0]==='FT / ET / Function Test');
        const stages=new Map();
        for(const test of tests){
          const label=normalized(test.row.relItem);
          const stage=label.replace(/^(?:RE-?)?(?:FT|ET[12]|FUNCTION(?:AL)?TEST)/,'');
          if(!stages.has(stage))stages.set(stage,[]);
          stages.get(stage).push(test);
        }
        const sampleRows=[...stages.values()].flatMap(stage=>{
          for(const prefix of ['FT','ET1','ET2','FUNCTION']){
            const matches=stage.filter(({row})=>normalized(row.relItem).replace(/^RE-?/,'').startsWith(prefix));
            if(matches.some(({row})=>numeric(row.qty)>0))return matches;
          }
          return [];
        });
        const quantities=sampleRows.map(({row})=>numeric(row.qty)).filter(q=>Number.isFinite(q)&&q>0);
        const total=quantities.length?quantities.reduce((sum,q)=>sum+q,0):null;
        const readoutEntry=entries.find(entry=>entry.readout);
        const testRuns=[];
        let testRun;
        for(const entry of entries){
          const {row}=entry;
          const isTest=tests.includes(entry);
          if(!isTest){
            testRun=undefined;
            enriched.push({...row,sampleQty:total??numeric(row.qty),interval:entry.interval,unit:entry.unit,completed:isComplete(row)});
            continue;
          }
          const name=normalized(row.relItem);
          const sameWindow=testRun?.name===name&&(!row.dateIn||row.dateIn===testRun.row.dateIn)
            &&(!row.dateOut||row.dateOut===testRun.row.dateOut);
          if(!sameWindow)testRuns.push(testRun={name,row,qty:0,completed:false});
          const qty=numeric(row.qty);
          if(Number.isFinite(qty)&&qty>0)testRun.qty+=qty;
          testRun.completed ||= isComplete(row);
        }
        for(const run of testRuns){
          const {row}=run;
          enriched.push({...row,sampleQty:run.qty||null,
            interval:readoutEntry?readoutEntry.interval:1,unit:readoutEntry?.unit??'',completed:run.completed});
        }
      }
    }
  }
  const groups = new Map();
  const seen = new Map();
  for (const row of enriched) {
    const duration = numeric(row.duration), delay = numeric(row.delay);
    if (!row.relItem || !/^\d{4}-\d{2}-\d{2}$/.test(row.dateIn) || !Number.isFinite(duration) || duration < 0) continue;
    const customer = normalized(customerOf(row));
    const criteria=groupCriteria(row.relItem,row.condition,row.criteria);
    const itemKey = durationKey(row.relItem,row.condition,criteria);
    const key = JSON.stringify([criteriaKey(criteria),itemKey]);
    const [name,conditionKey]=JSON.parse(itemKey);
    const electrical=name==='FT / ET / Function Test';
    const identity = JSON.stringify([customer,row.relNo,row.sheetName,row.criteria,row.relItem,row.dateIn,row.dateOut,duration,delay,row.interval,row.sampleQty,electrical?row.rowNumber:null]);
    const done = row.completed;
    if (seen.has(identity)) {
      seen.get(identity).done ||= done;
      continue;
    }
    const bareReadout=/^\d+(?:HRS?|HOURS?)$/.test(normalized(row.relItem));
    const point = {customer, basis:durationBasis(row.relItem,row.condition,criteria), sheetName:row.sheetName||row.relNo||'—', date: row.dateIn, duration, delay: Number.isFinite(delay) ? delay : null, done,
      label:bareReadout&&['UHAST','BHAST','HTST'].includes(name)?name+' '+row.relItem:row.relItem,
      qty:row.sampleQty,interval:row.interval,unit:row.unit};
    seen.set(identity, point);
    if (!groups.has(key)) {
      groups.set(key, {key,criteria,itemKey,item:name,condition:conditionKey,points:[]});
    }
    groups.get(key).points.push(point);
  }
  return [...groups.values()].sort((a,b) => a.item.localeCompare(b.item, undefined, {numeric:true}) || a.condition.localeCompare(b.condition));
}

export function recommendedDays(points) {
  const values = points.filter(p => p.done).map(p => p.duration + (p.delay ?? 0))
    .filter(n => n >= 0).sort((a,b) => a-b);
  if (!values.length) return null;
  const middle = Math.floor(values.length / 2);
  return {days: Math.round(values.length % 2 ? values[middle] : (values[middle-1]+values[middle])/2), count: values.length};
}

export const durationRate=p=>{
  const actual=p.duration+(p.delay??0);
  if(!p.done||!Number.isFinite(actual)||actual<0)return null;
  if(p.basis==='actual')return actual;
  if(!(p.qty>0))return null;
  if(p.basis==='qty')return actual/p.qty;
  return p.interval>0?actual/p.qty/p.interval:null;
};
const rate=durationRate;
const median=values=>{
  const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
  return sorted.length?(sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2:null;
};
export function durationRecommendations(groups) {
  const index = new Map();
  for(const group of groups){
    for(const customer of new Set(group.points.map(p=>p.customer))){
      const value=median(group.points.filter(p=>p.customer===customer).map(rate));
      if(value!==null)index.set(JSON.stringify([customer,group.key]),value);
    }
  }
  const lookup=(customer,item,condition,criteria)=>{
    const key=JSON.stringify([criteriaKey(groupCriteria(item,condition,criteria)),durationKey(item,condition,criteria)]);
    return index.get(JSON.stringify([normalized(customer),key]));
  };
  lookup.estimate=(customer,item,condition,criteria,qty,interval,unit)=>{
    const itemKey=durationKey(item,condition,criteria);
    const criteriaName=groupCriteria(item,condition,criteria);
    const matches=groups.filter(group=>group.itemKey===itemKey);
    const exact=matches.filter(group=>criteriaKey(group.criteria)===criteriaKey(criteriaName));
    const source=(exact.length?exact:matches).flatMap(group=>group.points);
    const own=source.filter(point=>point.customer===normalized(customer)&&rate(point)!==null);
    const points=own.length?own:source;
    const group={item:identify(item,condition,criteria)[0],condition,criteria:criteriaName};
    const result=estimateSample(group,points,{qty,interval,unit});
    return {...result,scope:own.length?normalized(customer):'전체 고객'};
  };
  lookup.customers=[...new Set(groups.flatMap(group=>group.points.map(point=>point.customer)))].filter(Boolean).sort();
  return lookup;
}

function estimateSample(group,points,sample){
  const basis=durationBasis(group.item,group.condition,group.criteria);
  const complete=points.filter(point=>rate(point)!==null);
  if(basis==='actual'){
    return {...sample,hours:complete.length?Math.round(mean(complete.map(point=>rate(point)*24))):null,
      count:complete.length,method:'완료 이력 평균'};
  }
  const exact=complete.filter(p=>p.qty===sample.qty&&(basis==='qty'||p.interval===sample.interval&&p.unit===sample.unit));
  const peers=exact.length?exact:complete.filter(p=>basis==='qty'||p.unit===sample.unit);
  const estimate=median(peers.map(rate));
  const projected=estimate===null||!(sample.qty>0)||(basis==='exposure'&&!(sample.interval>0))?null:
    estimate*24*sample.qty*(basis==='qty'?1:sample.interval);
  const exposureFloor=['HTST','UHAST','BHAST'].includes(group.item)&&sample.unit==='hr'?sample.interval:0;
  const hours=exact.length?mean(exact.map(p=>(p.duration+(p.delay??0))*24)):
    projected===null?null:Math.max(exposureFloor,projected);
  return {...sample,hours:hours===null?null:Math.round(hours),count:peers.length,
    method:exact.length?'같은 조건 평균':hours===null?'완료 이력 없음':
      projected<exposureFloor?'지수 환산 · 시험 시간 하한':'완료 이력 중앙 지수 환산'};
}

export function representativeDurations(group, points, quantity=null) {
  const basis=durationBasis(group.item,group.condition,group.criteria);
  const complete=points.filter(point=>rate(point)!==null);
  if(basis==='actual'){
    return [estimateSample(group,complete,{qty:null,interval:null,unit:''})];
  }
  const typical={
    HTST:[168,332,500],
    TC:[200,500,300],
    UHAST:[96]
  }[group.item];
  const cases=[];
  if(typical){
    const quantities=quantity?[quantity]:[77,231];
    for(const qty of quantities)for(const interval of typical){
      cases.push({qty,interval,unit:group.item==='TC'?'cycle':'hr'});
    }
  }else{
    const counts=new Map();
    for(const point of complete){
      if(quantity&&point.qty!==quantity)continue;
      const sample={qty:point.qty,interval:basis==='qty'?null:point.interval,unit:basis==='qty'?'':point.unit};
      const key=JSON.stringify(sample);
      const item=counts.get(key)||{...sample,count:0};
      item.count++;counts.set(key,item);
    }
    cases.push(...[...counts.values()].sort((a,b)=>b.count-a.count||a.qty-b.qty||a.interval-b.interval).slice(0,3));
  }
  if(!cases.length)return [{qty:quantity,interval:null,unit:'',hours:null,count:0,method:'완료 이력 없음'}];
  return cases.map(sample=>estimateSample(group,complete,sample));
}

function renderRepresentative(host, groups, pointsFor, quantity){
  if(!host)return;
  host.replaceChildren();
  if(!groups.length)return;
  const title=document.createElement('h3');
  title.textContent='대표 조건별 소요 시간';
  const note=document.createElement('p');
  note.textContent='완료 이력의 Actual Duration + Delay를 시간 단위로 반올림합니다. 같은 조건의 이력이 없으면 중앙 지수로 환산합니다.';
  const scroll=document.createElement('div');scroll.className='duration-table';
  const table=document.createElement('table'),head=table.createTHead().insertRow(),body=table.createTBody();
  for(const label of ['Criteria','Rel item / Condition','Qty','시험 구간','대표 소요 시간','근거','이력 수']){
    const cell=document.createElement('th');cell.scope='col';cell.textContent=label;head.append(cell);
  }
  for(const group of groups)for(const sample of representativeDurations(group,pointsFor(group),quantity)){
    const row=body.insertRow();
    const interval=sample.interval!=null&&sample.unit?sample.interval+' '+sample.unit:'—';
    const hours=sample.hours===null?'—':[
      sample.hours.toLocaleString('ko-KR')+'시간',
      sample.hours>=24?' ('+Math.floor(sample.hours/24)+'일'+(sample.hours%24?' '+sample.hours%24+'시간':'')+')':''
    ].join('');
    for(const value of [group.criteria,[group.item,group.condition].filter(Boolean).join(' · '),
      sample.qty??'—',interval,hours,sample.method,sample.count]){
      const cell=row.insertCell();cell.textContent=value;
    }
  }
  scroll.append(table);host.append(title,note,scroll);
}

function chart(title, points, valueOf, unit='일') {
  const card = document.createElement('section');
  const heading = document.createElement('h3');
  heading.textContent = title;
  const stats = document.createElement('p');
  card.append(heading, stats);
  const data = points.map(p => ({...p, source:p, value:valueOf(p)})).filter(p => Number.isFinite(p.value));
  if (!data.length) {
    stats.textContent = '기록 없음';
    return card;
  }
  const values = data.map(p => p.value), average = mean(values);
  const deviation = data.length > 1 ? Math.sqrt(values.reduce((sum,v) => sum+(v-average)**2,0)/(values.length-1)) : null;
  const fmt=value=>Number.isFinite(value)&&value!==0&&Math.abs(value)<0.01?value.toPrecision(3):format(value);
  stats.textContent = `n=${data.length} · 평균 ${fmt(average)} ${unit} · 표준편차 ${fmt(deviation)} ${unit}`;
  const canvas = document.createElement('canvas');
  canvas.width = 800; canvas.height = 320;
  canvas.style.width = '100%';
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',title+' · '+stats.textContent);
  const ctx = canvas.getContext('2d');
  const times = data.map(p => Date.parse(p.date));
  const first = Math.min(...times), last = Math.max(...times);
  let low = Math.min(...values, average-(deviation??0)), high = Math.max(...values, average+(deviation??0));
  const pad = (high-low)*0.08 || Math.abs(high)*0.1 || 0.0001;
  low -= pad; high += pad;
  const x = time => first===last ? 420 : 64+(time-first)/(last-first)*704;
  const y = value => 266-(value-low)/(high-low)*244;
  ctx.font = '15px sans-serif';
  ctx.fillStyle='#526b83';
  ctx.strokeStyle='#dbe6ef';
  for(let i=0;i<=4;i++){
    const v=low+(high-low)*i/4, pos=y(v);
    ctx.fillText(fmt(v),4,pos+5);
    ctx.beginPath();ctx.moveTo(64,pos);ctx.lineTo(768,pos);ctx.stroke();
  }
  if(deviation!==null){
    ctx.fillStyle='#e8f3fb';ctx.fillRect(64,y(average+deviation),704,y(average-deviation)-y(average+deviation));
  }
  ctx.strokeStyle='#7f94ab';ctx.setLineDash([6,5]);
  ctx.beginPath();ctx.moveTo(64,y(average));ctx.lineTo(768,y(average));ctx.stroke();ctx.setLineDash([]);
  ctx.strokeStyle='#156daf';ctx.fillStyle='#156daf';ctx.lineWidth=2;
  ctx.beginPath();data.forEach((p,i)=>i ? ctx.lineTo(x(times[i]),y(p.value)) : ctx.moveTo(x(times[i]),y(p.value)));ctx.stroke();
  data.forEach((p,i)=>{ctx.beginPath();ctx.arc(x(times[i]),y(p.value),4,0,Math.PI*2);ctx.fill();});
  ctx.fillStyle='#526b83';
  ctx.fillText(data[0].date,64,288);
  if(first!==last)ctx.fillText(data.at(-1).date,680,288);
  ctx.fillText('Date in',394,312);
  card.append(canvas);
  card.durationPlot={canvas,points:data.map(p=>p.source),positions:data.map((p,i)=>({x:x(times[i]),y:y(p.value)}))};
  return card;
}

export function renderDurationTrend(host, groups) {
  const customer = host.querySelector('#durationCustomer');
  const criteria = host.querySelector('#durationCriteria');
  const qty = host.querySelector('#durationQty');
  const output = host.querySelector('#durationCharts');
  const representative = host.querySelector('#durationRepresentative');
  const fill = (select, options) => {
    const previous = select.value;
    select.replaceChildren(...options.map(([value,label]) => new Option(label,value)));
    if (options.some(([value]) => value===previous)) select.value=previous;
  };
  const customers = [...new Set(groups.flatMap(g=>g.points.map(p=>p.customer)))].filter(Boolean).sort();
  fill(customer,[['','전체 고객'],...customers.map(c=>[c,c])]);
  const customerPoints = group => group.points.filter(p=>!customer.value||p.customer===customer.value);
  const customerGroups = () => groups.filter(g=>customerPoints(g).length);
  const selectedGroups = () => customerGroups()
    .filter(g=>!criteria.value||criteriaKey(g.criteria)===criteria.value)
    .sort((a,b)=>a.criteria.localeCompare(b.criteria)||a.item.localeCompare(b.item)||a.condition.localeCompare(b.condition));
  const draw = () => {
    output.replaceChildren();
    const displayed=selectedGroups();
    renderRepresentative(representative,displayed,customerPoints,qty.value?Number(qty.value):null);
    let currentCriteria='';
    for(const group of displayed){
      const basis=durationBasis(group.item,group.condition,group.criteria),actual=basis==='actual',perQty=basis==='qty';
      const points=customerPoints(group).filter(p=>actual||!qty.value||String(p.qty)===qty.value).sort((a,b)=>a.date.localeCompare(b.date));
      if(!points.some(p=>rate(p)!==null))continue;
      if(currentCriteria!==group.criteria){
        currentCriteria=group.criteria;
        const criteriaHeading=document.createElement('h3');criteriaHeading.textContent=currentCriteria;
        criteriaHeading.className='duration-criteria-heading';
        output.append(criteriaHeading);
      }
      const section=document.createElement('section');section.className='duration-item';
      const title=document.createElement('h3');
      title.textContent=[group.item,group.condition].filter(Boolean).join(' · ');
      const recommendation=document.createElement('p');
      const value=median(points.map(rate)),unit=!actual&&!perQty?points.find(p=>p.unit)?.unit:'';
      const divisor=actual?'':' / Qty'+(unit?' / '+unit:'');
      recommendation.textContent=value!==null
        ? `적용 지수 ${value.toPrecision(5)} 일${divisor} · 완료 이력 중앙값`
        : '추천에 사용할 완료 이력이 없습니다.';
      const pair=document.createElement('div');pair.className='duration-pair';
      const plot=chart('Actual Duration + Delay'+divisor,points,p=>rate(p)===null?null:rate(p)*24,'시간');
      pair.append(plot);
      const detail=document.createElement('section'),scroll=document.createElement('div');
      scroll.className='duration-table';
      const table=document.createElement('table'),head=table.createTHead().insertRow(),body=table.createTBody();
      const headers=['Date in','Customer','Rel Sheet','Rel item',...actual?[]:['Qty'],...actual||perQty?[]:['시험 구간'],'Actual Duration + Delay (시간)',...actual?[]:[perQty?'Test 시간 / Qty':'시간 / Qty / 구간 단위']];
      for(const label of headers){
        const cell=document.createElement('th');cell.scope='col';cell.textContent=label;head.append(cell);
      }
      const tablePoints=points.filter(p=>rate(p)!==null).slice().reverse();
      for(const p of tablePoints){
        const row=body.insertRow();
        for(const text of [p.date,p.customer,p.sheetName,p.label,...actual?[]:[p.qty],...actual||perQty?[]:[p.unit?`${p.interval} ${p.unit}`:'—'],format((p.duration+(p.delay??0))*24),...actual?[]:[(rate(p)*24).toPrecision(4)]]){
          row.insertCell().textContent=text;
        }
      }
      if(!body.rows.length){const cell=body.insertRow().insertCell();cell.colSpan=headers.length;cell.textContent='완료 이력이 없습니다.';}
      scroll.append(table);detail.append(scroll);pair.append(detail);
      section.append(title,recommendation,pair);output.append(section);
      if(plot.durationPlot)linkDurationSelection(section,plot.durationPlot,table,tablePoints);
    }
    if(!output.children.length)output.textContent='조회 결과가 없습니다.';
  };
  const filterQty = () => {
    const actual=selectedGroups().length>0&&selectedGroups().every(g=>durationBasis(g.item,g.condition,g.criteria)==='actual');
    qty.closest('label').hidden=actual;
    if(actual)qty.value='';
    const quantities=[...new Set(selectedGroups().flatMap(customerPoints).filter(p=>p.qty>0).map(p=>p.qty))].sort((a,b)=>a-b);
    fill(qty,[['','전체 수량'],...quantities.map(q=>[String(q),String(q)])]);
    draw();
  };
  const filterCriteria=()=>{
    const names=new Map(customerGroups().map(g=>[criteriaKey(g.criteria),g.criteria]));
    fill(criteria,[['','전체 Criteria'],...[...names].sort((a,b)=>a[1].localeCompare(b[1]))]);
    filterQty();
  };
  customer.onchange=filterCriteria;
  criteria.onchange=filterQty;
  qty.onchange=draw;
  filterCriteria();
}
