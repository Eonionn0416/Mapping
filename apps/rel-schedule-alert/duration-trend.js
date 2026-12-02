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
const criteriaKey=value=>normalized(value).replace(/^PRECONDITION$/,'PRECON').replace(/^TC(?=WITH)/,'THERMALCYCLE');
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
    const criteria=row.criteria||'Criteria 미기재';
    const itemKey = durationKey(row.relItem,row.condition,criteria);
    const key = JSON.stringify([criteriaKey(criteria),itemKey]);
    const [name,conditionKey]=JSON.parse(itemKey);
    const electrical=name==='FT / ET / Function Test';
    const identity = JSON.stringify([customer,row.relNo||row.sheetName,row.criteria,row.relItem,row.dateIn,row.dateOut,duration,delay,row.interval,row.sampleQty,electrical?row.rowNumber:null]);
    const done = row.completed;
    if (seen.has(identity)) {
      seen.get(identity).done ||= done;
      continue;
    }
    const bareReadout=/^\d+(?:HRS?|HOURS?)$/.test(normalized(row.relItem));
    const point = {customer, date: row.dateIn, duration, delay: Number.isFinite(delay) ? delay : null, done,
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

const rate=p=>p.done&&p.qty>0&&p.interval>0&&p.duration+(p.delay??0)>=0?(p.duration+(p.delay??0))/p.qty/p.interval:null;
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
  return (customer,item,condition,criteria)=>{
    const key=JSON.stringify([criteriaKey(criteria),durationKey(item,condition,criteria)]);
    return index.get(JSON.stringify([normalized(customer),key]));
  };
}

function chart(title, points, valueOf, unit='일') {
  const card = document.createElement('section');
  const heading = document.createElement('h3');
  heading.textContent = title;
  const stats = document.createElement('p');
  card.append(heading, stats);
  const data = points.map(p => ({...p, value:valueOf(p)})).filter(p => Number.isFinite(p.value));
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
  return card;
}

export function renderDurationTrend(host, groups) {
  const customer = host.querySelector('#durationCustomer');
  const criteria = host.querySelector('#durationCriteria');
  const qty = host.querySelector('#durationQty');
  const item = host.querySelector('#durationItem');
  const output = host.querySelector('#durationCharts');
  const fill = (select, options) => {
    const previous = select.value;
    select.replaceChildren(...options.map(([value,label]) => new Option(label,value)));
    if (options.some(([value]) => value===previous)) select.value=previous;
  };
  const customers = [...new Set(groups.flatMap(g=>g.points.map(p=>p.customer)))].filter(Boolean).sort();
  fill(customer,[['','전체 고객'],...customers.map(c=>[c,c])]);
  const draw = () => {
    const group = groups.find(g=>g.key===item.value);
    const points = (group?.points??[]).filter(p=>(!customer.value||p.customer===customer.value)&&(!qty.value||String(p.qty)===qty.value)).sort((a,b)=>a.date.localeCompare(b.date));
    const recommendation=median(points.map(rate));
    const unit=points.find(p=>p.unit)?.unit;
    const unitLabel='일 / Qty'+(unit?' / '+unit:'');
    host.querySelector('#durationRecommendation').textContent = recommendation!==null
      ? `적용 지수 ${recommendation.toPrecision(5)} ${unitLabel} · 완료 이력 중앙값`
      : '추천에 사용할 완료 이력이 없습니다.';
    output.replaceChildren(...(points.length ? [
      chart('(Duration + Delay) / Qty'+(unit?' / '+unit:''),points,p=>rate(p)===null?null:rate(p)*24,'시간')
    ] : []));
    const rates=points.filter(p=>rate(p)!==null);
    const table=host.querySelector('#durationRateRows');
    table.replaceChildren(...rates.slice().reverse().map(p=>{
      const row=document.createElement('tr');
      for(const value of [p.date,p.customer,p.label,p.qty,p.unit?`${p.interval} ${p.unit}`:'—',
        (rate(p)*24).toPrecision(4)]){
        const cell=row.insertCell();cell.textContent=value;
      }
      return row;
    }));
  };
  const customerGroups = () => groups.filter(g=>g.points.some(p=>!customer.value||p.customer===customer.value));
  const filterQty = () => {
    const points=groups.find(g=>g.key===item.value)?.points??[];
    const quantities=[...new Set(points.filter(p=>(!customer.value||p.customer===customer.value)&&p.qty>0).map(p=>p.qty))].sort((a,b)=>a-b);
    fill(qty,[['','전체 수량'],...quantities.map(q=>[String(q),String(q)])]);
    draw();
  };
  const filterItems = () => {
    fill(item,customerGroups().filter(g=>criteriaKey(g.criteria)===criteria.value)
      .map(g=>[g.key,[g.item,g.condition].filter(Boolean).join(' · ')]));
    filterQty();
  };
  const filterCriteria=()=>{
    const names=new Map(customerGroups().map(g=>[criteriaKey(g.criteria),g.criteria]));
    fill(criteria,[...names].sort((a,b)=>a[1].localeCompare(b[1])));
    filterItems();
  };
  customer.onchange=filterCriteria;
  criteria.onchange=filterItems;
  item.onchange=filterQty;
  qty.onchange=draw;
  filterCriteria();
}
