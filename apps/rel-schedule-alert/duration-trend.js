const normalized = value => String(value ?? '').normalize('NFKC').trim().toUpperCase()
  .replace(/[°·]/g, '').replace(/[−–]/g, '-').replace(/\s+/g, '');

export function durationKey(item, condition) {
  const name = normalized(item);
  if (name.includes('SAT')) return JSON.stringify(['SAT','']);
  if (/^(?:RE-?)?(?:FT|ET[12])(?:\(|$|\d)/.test(name)) return JSON.stringify(['FT / ET','']);
  const stress = name.match(/^(TC|UHAST|BHAST|HTST)\d/);
  return JSON.stringify([stress?.[1] ?? name, name==='SHIPMENT' ? '' : normalized(condition)]);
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
        const readout = normalized(row.relItem).match(/^(TC|UHAST|HTST|BHAST)(\d+)/);
        if (!segment.length || readout) segments.push(segment=[]);
        const cumulative=readout?Number(readout[2]):null;
        const last=readout?(previous.get(readout[1])??0):0;
        const interval=readout&&cumulative>last?cumulative-last:null;
        if(readout)previous.set(readout[1],cumulative);
        segment.push({row,interval,unit:readout?.[1]==='TC'?'cycle':'hr'});
      }
      // A leading T0 SAT belongs to the first readout when it has no test of its own.
      if(segments.length>1&&!segments[0].some(({row})=>JSON.parse(durationKey(row.relItem,''))[0]==='FT / ET')&&segments[0].every(({interval})=>interval===null)){
        segments[1].unshift(...segments.shift());
      }
      for (const entries of segments) {
        const tests=entries.filter(({row})=>JSON.parse(durationKey(row.relItem,''))[0]==='FT / ET');
        const stages=new Map();
        for(const test of tests){
          const label=normalized(test.row.relItem);
          const stage=label.replace(/^(?:RE-?)?(?:FT|ET[12])/,'');
          if(!stages.has(stage))stages.set(stage,[]);
          stages.get(stage).push(test);
        }
        const sampleRows=[...stages.values()].flatMap(stage=>{
          for(const prefix of ['FT','ET1','ET2']){
            const matches=stage.filter(({row})=>normalized(row.relItem).replace(/^RE-?/,'').startsWith(prefix));
            if(matches.some(({row})=>numeric(row.qty)>0))return matches;
          }
          return [];
        });
        const quantities=sampleRows.map(({row})=>numeric(row.qty)).filter(q=>Number.isFinite(q)&&q>0);
        const total=quantities.length?quantities.reduce((sum,q)=>sum+q,0):null;
        const testAnchor=new Map();
        for(const entry of entries){
          const {row}=entry;
          const isTest=tests.includes(entry);
          const key=normalized(row.relItem);
          if(isTest&&(row.dateIn||numeric(row.duration)!==null))testAnchor.set(key,row);
          const anchor=isTest?testAnchor.get(key):null;
          const sampleQty=isTest?numeric(row.qty):total??numeric(row.qty);
          enriched.push({...row,dateIn:row.dateIn||anchor?.dateIn,duration:row.duration??anchor?.duration,
            delay:row.delay??anchor?.delay, sampleQty,interval:entry.interval,unit:entry.unit,
            completed:isComplete(row)||Boolean(anchor&&isComplete(anchor))});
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
    const itemKey = durationKey(row.relItem, row.condition);
    const key = itemKey;
    const [name,conditionKey]=JSON.parse(key);
    const electrical=name==='FT / ET';
    const identity = JSON.stringify([customer,row.relNo||row.sheetName,row.criteria,row.relItem,row.dateIn,row.dateOut,duration,delay,row.interval,row.sampleQty,electrical?row.rowNumber:null]);
    const done = row.completed;
    if (seen.has(identity)) {
      seen.get(identity).done ||= done;
      continue;
    }
    const stepKey = /^(TC|UHAST|BHAST|HTST)\d/.test(normalized(row.relItem))
      ? JSON.stringify([normalized(row.relItem),normalized(row.condition)]) : itemKey;
    const point = {customer, date: row.dateIn, duration, delay: Number.isFinite(delay) ? delay : null, done,stepKey,
      qty:row.sampleQty,interval:row.interval,unit:row.unit};
    seen.set(identity, point);
    if (!groups.has(key)) {
      groups.set(key, {key, itemKey, item: ['SAT','FT / ET','TC','UHAST','BHAST','HTST'].includes(name)?name:row.relItem,
        condition: conditionKey ? (row.condition ?? '') : '', points: []});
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

export function durationRecommendations(groups) {
  const samples = new Map();
  for (const group of groups) {
    for (const point of group.points) {
      const key = JSON.stringify([point.customer,point.stepKey]);
      if (!samples.has(key)) samples.set(key, []);
      samples.get(key).push(point);
    }
  }
  const recommendations = new Map([...samples].map(([key,points])=>[key,recommendedDays(points)?.days]));
  return (customer,item,condition) => {
    const key = /^(TC|UHAST|BHAST|HTST)\d/.test(normalized(item))
      ? JSON.stringify([normalized(item),normalized(condition)]) : durationKey(item,condition);
    return recommendations.get(JSON.stringify([normalized(customer),key]));
  };
}

function chart(title, points, valueOf) {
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
  stats.textContent = `n=${data.length} · 평균 ${format(average)}일 · 표준편차 ${format(deviation)}일`;
  const canvas = document.createElement('canvas');
  canvas.width = 800; canvas.height = 320;
  canvas.style.width = '100%';
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',title+' · '+stats.textContent);
  const ctx = canvas.getContext('2d');
  const times = data.map(p => Date.parse(p.date));
  const first = Math.min(...times), last = Math.max(...times);
  let low = Math.min(...values, average-(deviation??0)), high = Math.max(...values, average+(deviation??0));
  const pad = (high-low)*0.08 || 1;
  low -= pad; high += pad;
  const x = time => first===last ? 420 : 64+(time-first)/(last-first)*704;
  const y = value => 266-(value-low)/(high-low)*244;
  ctx.font = '15px sans-serif';
  ctx.fillStyle='#526b83';
  ctx.strokeStyle='#dbe6ef';
  for(let i=0;i<=4;i++){
    const v=low+(high-low)*i/4, pos=y(v);
    ctx.fillText(format(v),4,pos+5);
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
    const recommendation = recommendedDays(points);
    host.querySelector('#durationRecommendation').textContent = recommendation
      ? `추천 Duration ${recommendation.days}일 · 완료 ${recommendation.count}건의 Duration + Delay 중앙값 반올림`
      : '추천에 사용할 완료 이력이 없습니다.';
    output.replaceChildren(...(points.length ? [
      chart('Duration (일)',points,p=>p.duration),
      chart('Duration + Delay (일)',points,p=>p.delay===null&&!p.done?null:p.duration+(p.delay??0)),
      chart('Delay (일)',points,p=>p.delay??(p.done?0:null))
    ] : []));
    const rates=points.filter(p=>p.qty>0);
    const units=new Set(rates.map(p=>p.interval?p.unit:''));
    host.querySelector('#durationRates').textContent=units.size===1&&rates.length
      ? '평균 Duration / Qty'+([...units][0]?' / '+[...units][0]:'')+' · '+format(mean(rates.map(p=>p.duration/p.qty/(p.interval??1)))*24)+' 시간'
      : '';
    const table=host.querySelector('#durationRateRows');
    table.replaceChildren(...rates.slice().reverse().map(p=>{
      const row=document.createElement('tr');
      for(const value of [p.date,p.customer,p.qty,p.interval?`${p.interval} ${p.unit}`:'—',
        (p.duration*24/p.qty/(p.interval??1)).toPrecision(4)]){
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
    fill(item,customerGroups()
      .map(g=>[g.key,[g.item,g.condition].filter(Boolean).join(' · ')]));
    filterQty();
  };
  customer.onchange=filterItems;
  item.onchange=filterQty;
  qty.onchange=draw;
  filterItems();
}
