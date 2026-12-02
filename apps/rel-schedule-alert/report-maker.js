const types=['Precon','TC','UHAST','BHAST','HTST'];
let durationRecommendation = () => undefined;
export function setDurationRecommendation(lookup) { durationRecommendation = lookup; }
const wholeDays = value => value === '' || value == null ? '' : Math.round(Number(value));
const soaks={
 'MSL3 · 192 h':'MSL3 · 30°C / 60% RH · 192 h',
 'MSL3a · 52 h':'MSL3a · 60°C / 60% RH · 52 h',
 'MSL3a · 40 h':'MSL3a · 60°C / 60% RH · 40 h',
 'MSL4a · 24 h':'MSL4a · 60°C / 60% RH · 24 h',
 'MSL4 · standard soak':'MSL4 · 30°C / 60% RH · 96 h'
};
const cycleConditions={TCA:'TCA · -55°C ~ 85°C',TCB:'TCB · -55°C ~ 125°C'};
const defaults={TC:[200,700,1000],UHAST:[96,192,264],BHAST:[264],HTST:[500,1000,1500]};
const coreHeaders=['Criteria','Rel item','Condition',"Assy' lot#",'FT lot#',"Q'ty",'Date in','Duration','Delay','Date out','Result','Status','Shipping','Fail mode','Remark'];
const lotHeaders=['Device','Lot','Substrate','EMC','T0 Good','T0 Rel','Backup','Remark','AI No#','DHL#'];
const row=(item,condition='',days='',shipping='',remark='')=>({item,condition,days,shipping,remark});
const shipment=direction=>row('Shipment','',3,'() To '+direction,'DHL#');
const tests=mode=>mode==='ET1 + ET2'?['ET1','ET2']:mode==='없음'?[]:[mode];
const positiveList=value=>value.split(/[,\s]+/).filter(Boolean).map(Number);
const shippingTest=(mode,suffix,returnToRel=true)=>{
 const flow=tests(mode);
 return flow.length?[shipment('FT'),...flow.map(test=>row(test+'('+suffix+')',test,4)),...(returnToRel?[shipment('Rel')]:[])]:[];
};
export function makeRows(type,options,stressTypes=[]){
 if(type==='Precon'){
  const result=[row('T0 SAT','',3,'() Invoice receive','DHL#'),
   row('TC',options.tcCycles+' cycles',1),row('Bake',options.bakeTemp+'°C · '+options.bakeHours+' h',Number(options.bakeHours)/24),
   row('Soak',soaks[options.soak],Number(soaks[options.soak].match(/(\d+) h$/)[1])/24)];
  if(options.reflow)result.push(row('Reflow',options.reflowTemp+'°C · '+options.reflowCycles+'x',1));
  if(options.postSat)result.push(row('Post MSL SAT','',3,'() To FGS'));
  for(const stress of stressTypes)result.push(...shippingTest(options.test,'MSL '+stress));
  if(options.postSat&&(options.test==='없음'||!stressTypes.length))result.push(shipment('FT'));
  return result;
 }
 let previous=0;
 const result=options.t0?[row('T0 SAT','',3,'() To Rel','DHL#')]:[];
 for(const point of options.readouts){
  const suffix=point+(type==='TC'?'X':'hrs');
  result.push(row(type+point+(type==='TC'?' cycles':' hrs'),options.condition,(point-previous)/(type==='TC'?Number(options.cyclesPerDay):24)));
  if(options.sat)result.push(row('SAT','',3,'() To FGS'));
  result.push(...shippingTest(options.test,suffix));
  if(options.test==='없음')result.push(shipment('Rel'));
  previous=point;
 }
 return result;
}
const iso=t=>new Date(t).toISOString().slice(0,10);
const timestamp=s=>s?Date.parse(s+'T00:00:00Z'):NaN;
export function schedule(blocks,receive){
 const first=timestamp(receive),result=[];
 let preconEnd=NaN;
 for(const block of blocks){
  let cursor=block.settings.withPrecon?preconEnd:first;
  for(const item of block.rows){
   const start=item.start?timestamp(item.start):cursor;
   const days=item.days===''?NaN:wholeDays(item.days);
   const end=item.end?timestamp(item.end):Number.isFinite(days)?start+days*86400000:NaN;
   result.push({criteria:block.criteria,...item,days:Number.isFinite(days)?days:'',start:Number.isFinite(start)?iso(start):'',end:Number.isFinite(end)?iso(end):''});
   cursor=end;
  }
  if(block.type==='Precon')preconEnd=cursor;
 }
 return result;
}
function mount(){
 const form=document.getElementById('makerForm');
 if(!form)return;
 const palette=document.getElementById('makerPalette'),stack=document.getElementById('makerStack'),lotsHost=document.getElementById('makerLots'),status=document.getElementById('makerStatus');
 const blocks=[],lots=[];
 const input=(value='',type='text')=>Object.assign(document.createElement('input'),{type,value});
 function button(parent,name,action){
  const b=document.createElement('button');b.type='button';b.textContent=name;b.onclick=action;parent.append(b);return b;
 }
 function field(parent,label,value,choices,type='text'){
  const wrapper=document.createElement('label');wrapper.append(label);
  const control=choices?document.createElement('select'):input(value,type);
  if(choices){for(const name of choices)control.add(new Option(name,name));control.value=value;}
  control.setAttribute('aria-label',label);wrapper.append(control);parent.append(wrapper);return control;
 }
 function grid(host,headers){
  const table=document.createElement('table');host.replaceChildren(table);
  const tr=table.createTHead().insertRow();
  for(const label of headers){const cell=document.createElement('th');cell.textContent=label;tr.append(cell);}
  return table.createTBody();
 }
 function drawLots(){
  const count=Number(form.elements.lotCount.value);
  if(!Number.isInteger(count)||count<1||count>100)return;
  const body=grid(lotsHost,['No',...lotHeaders]);
  for(let i=0;i<count;i++){
   const values=lots[i]??(lots[i]=Array(lotHeaders.length).fill(''));
   const tr=body.insertRow();tr.insertCell().textContent=i+1;
   lotHeaders.forEach((label,j)=>{const el=input(values[j]);el.setAttribute('aria-label',label+' '+(i+1));el.oninput=()=>values[j]=el.value;tr.insertCell().append(el);});
  }
 }
 form.elements.lotCount.oninput=drawLots;drawLots();
 const stress=()=>[...new Set(blocks.map(b=>b.type).filter(t=>t!=='Precon'))];
 const testsOptions=['없음','ET1','ET1 + ET2','FT'];
 function applyRecommendedDuration(item){
  if(item.manualDuration)return;
  const recommended=durationRecommendation(form.elements.customer.value,item.item,item.condition);
  item.days=wholeDays(recommended??item.defaultDays);
 }
 form.elements.customer.addEventListener('change',()=>{
  for(const block of blocks){
   block.rows.forEach(applyRecommendedDuration);
   drawRows(block);
  }
  updateDates();
 });
 function criteriaName(block){
  if(block.type==='Precon')return 'Precon';
  const type=block.type==='TC'?'Thermal Cycle':block.type;
  return type+(block.settings.withPrecon?' With Precon':' With out Precon');
 }
 function updateDates(){
  const rows=schedule(blocks,form.elements.receive.value);
  let index=0;
  for(const block of blocks)for(const item of block.rows){
   const auto=rows[index++];
   item.startInput.placeholder=auto.start;item.endInput.placeholder=auto.end;
  }
 }
 form.elements.receive.onchange=updateDates;
 function drawRows(block){
  const headers=['Rel item','Condition','Lot 행','Qty','Date in','Duration (days)','Date out','Shipping','Remark',''];
  const body=grid(block.host,headers);
  block.rows.forEach((item,index)=>{
   const tr=body.insertRow();
   for(const [j,key] of ['item','condition','lot','qty','start','days','end','shipping','remark'].entries()){
   const el=input(item[key]??'',key==='days'?'number':'text');
    if(key==='days'){el.min='0';el.step='1';}
    if(key==='start'||key==='end'){el.pattern='[0-9]{4}-[0-9]{2}-[0-9]{2}';item[key+'Input']=el;}
    el.setAttribute('aria-label',headers[j]+' '+(index+1));
    el.oninput=()=>{
     item[key]=el.value;
     if(key==='days')item.manualDuration=true;
     updateDates();
    };
    if(key==='days')el.onchange=()=>{item.days=el.value=wholeDays(el.value);updateDates();};
    tr.insertCell().append(el);
   }
   button(tr.insertCell(),'삭제',()=>{block.rows.splice(index,1);drawRows(block);updateDates();});
  });
 }
 function prepareRows(rows){
  for(const item of rows){item.defaultDays=item.days;applyRecommendedDuration(item);}
  return rows;
 }
 function syncPrecon(){
  const valid=stress();
  for(const b of blocks.filter(b=>b.type==='Precon')){
   b.rows=b.rows.filter(r=>!r.stress||valid.includes(r.stress));
   if(b.settings.test!=='없음')for(const type of valid){
    if(!b.targets?.includes(type))b.rows.push(...prepareRows(shippingTest(b.settings.test,'MSL '+type).map(r=>({...r,stress:type}))));
   }
   b.targets=valid;drawRows(b);
  }
 }
 function add(type){
  const block={type,settings:{},rows:[]},settings=block.settings;
  const card=document.createElement('article');card.className='maker-block';
  const head=document.createElement('header'),title=document.createElement('h3');
  const fields=document.createElement('div');fields.className='maker-fields';
  const tools=document.createElement('div');tools.className='maker-actions';
  block.host=document.createElement('div');block.host.className='maker-scroll';
  card.append(head,fields,tools,block.host);head.append(title);stack.append(card);blocks.push(block);
  function setting(key,label,value,choices,type){
   settings[key]=value;const el=field(fields,label,value,choices,type);
   el.onchange=()=>settings[key]=el.value;return el;
  }
  function check(key,label,value){
   const wrap=document.createElement('label'),el=input('','checkbox');
   el.checked=value;settings[key]=value;el.onchange=()=>settings[key]=el.checked;
   wrap.append(label,el);fields.append(wrap);return el;
  }
  setting('test','전기 검사',type==='Precon'?'없음':'FT',testsOptions);
  if(type==='Precon'){
   setting('tcCycles','TC cycles','3',null,'number');setting('bakeTemp','Bake °C','125',null,'number');
   setting('bakeHours','Bake h','24',null,'number');setting('soak','Soak 조건',Object.keys(soaks)[0],Object.keys(soaks));
   check('reflow','Reflow',true);setting('reflowTemp','Reflow °C','260',null,'number');
   setting('reflowCycles','Reflow cycles','3',null,'number');check('postSat','Post MSL SAT',true);
  }else{
   const hasPrecon=blocks.slice(0,-1).some(b=>b.type==='Precon');
   const pre=check('withPrecon','With Precon',hasPrecon),t0=check('t0','T0 SAT',!hasPrecon);
   pre.onchange=()=>{settings.withPrecon=pre.checked;settings.t0=t0.checked=!pre.checked;};
   check('sat','Readout SAT',true);
   const readouts=setting('readoutText',type==='TC'?'Readout cycles':'Readout hours',defaults[type].join(', '));
   const count=field(fields,'Readout 개수',String(defaults[type].length),null,'number');count.min='1';count.max='30';
   button(tools,'Readout 채우기',()=>{
    const n=Number(count.value);if(!Number.isInteger(n)||n<1||n>30){status.textContent='Readout 개수는 1~30입니다.';return;}
    const d=defaults[type],step=d.length===1?d[0]:d.at(-1)-d.at(-2);
    settings.readoutText=readouts.value=Array.from({length:n},(_,i)=>d[i]??d.at(-1)+step*(i-d.length+1)).join(', ');
    generate();
   });
   if(type==='TC'){
    setting('cyclesPerDay','계획 cycles/day','34',null,'number').min='1';
    const condition=setting('tcProfile','TC 조건','TCB',Object.keys(cycleConditions));
    condition.onchange=()=>settings.tcProfile=condition.value;
   }else setting('condition','시험 조건',{HTST:'150°C',UHAST:'130°C / 85% RH / 230 kPa',BHAST:'110°C / 85% RH / 1.1 Vcc'}[type]);
  }
  function generate(){
   if(type!=='Precon'){
    settings.readouts=positiveList(settings.readoutText);
    if(!settings.readouts.length||settings.readouts.some((n,i)=>!Number.isSafeInteger(n)||n<=0||(i>0&&n<=settings.readouts[i-1]))){
     status.textContent='Readout은 오름차순 양의 정수로 입력하세요.';return;
    }
    if(type==='TC'){
     if(!(Number(settings.cyclesPerDay)>0)){status.textContent='계획 cycles/day는 0보다 커야 합니다.';return;}
     settings.condition=cycleConditions[settings.tcProfile];
    }
   }
   block.criteria=criteriaName(block);title.textContent=block.criteria;
   block.targets=[];
   block.rows=prepareRows(makeRows(type,settings));
   syncPrecon();drawRows(block);updateDates();status.textContent='';
  }
  button(tools,'설정으로 행 생성',()=>{
   if(block.rows.length&&!window.confirm('이 Criteria의 행을 기본값으로 다시 만들까요?'))return;
   generate();
  });
  button(tools,'행 추가',()=>{block.rows.push(row(''));drawRows(block);updateDates();});
  button(head,'위로',()=>{
   const index=blocks.indexOf(block);if(index<=0)return;
   blocks.splice(index,1);blocks.splice(index-1,0,block);card.previousElementSibling.before(card);updateDates();
  });
  button(head,'Criteria 삭제',()=>{
   blocks.splice(blocks.indexOf(block),1);card.remove();syncPrecon();updateDates();
  });
  generate();
 }
 for(const type of types){
  const b=button(palette,type,()=>add(type));b.draggable=true;
  b.ondragstart=e=>{e.dataTransfer.setData('application/x-rel-criteria',type);e.dataTransfer.effectAllowed='copy';};
 }
 stack.ondragover=e=>{if(!e.dataTransfer.types.includes('application/x-rel-criteria'))return;e.preventDefault();stack.classList.add('dragging');};
 stack.ondragleave=e=>{if(!stack.contains(e.relatedTarget))stack.classList.remove('dragging');};
 stack.ondrop=e=>{e.preventDefault();stack.classList.remove('dragging');const type=e.dataTransfer.getData('application/x-rel-criteria');if(types.includes(type))add(type);};
 form.onsubmit=e=>{
  e.preventDefault();
  try{
   const meta=Object.fromEntries(new FormData(form));
   if(!blocks.length){status.textContent='Criteria를 하나 이상 추가하세요.';return;}
   if(blocks.some((b,i)=>b.settings.withPrecon&&!blocks.slice(0,i).some(p=>p.type==='Precon'))){
    status.textContent='With Precon Criteria보다 앞에 Precon을 배치하세요.';return;
   }
   const entries=blocks.flatMap(b=>b.rows);
   if(entries.some(r=>[r.start,r.end].some(d=>d&&(!Number.isFinite(timestamp(d))||iso(timestamp(d))!==d)))){
    status.textContent='Date in / Date out은 YYYY-MM-DD 형식의 유효한 날짜로 입력하세요.';return;
   }
   const planned=schedule(blocks,meta.receive);
   if(planned.some(r=>(r.start&&!Number.isFinite(timestamp(r.start)))||(r.end&&r.start&&r.end<r.start))){
    status.textContent='Date in / Date out을 확인하세요.';return;
   }
   const lotRows=lots.slice(0,Number(meta.lotCount));
   const serial=value=>value?timestamp(value)/86400000+25569:'';
   const values=[[],['Title',meta.title],['Receive date',serial(meta.receive)],['Package Type',meta.packageType],['PKG Size',meta.packageSize],['Lead Size',meta.lead],['Rel.#',meta.relNo],[],['Change From',meta.changeFrom],['Change To',meta.changeTo],[],['T0 Test result'],['No',...lotHeaders],
    ...lotRows.map((r,i)=>[i+1,...r]),[],['Report','Due date','Delay','Send to Cust','Approval'],['Interim'],['Full Qual Rel'],['T1 sanity'],['Pre-MP SIT'],['T2 sanity'],[],coreHeaders];
   const firstSchedule=values.length+1;
   let offset=0;
   for(const block of blocks) for(const r of planned.slice(offset,offset+=block.rows.length)){
    const electrical=/^(FT|ET1|ET2)\(/.test(r.item);
    const assigned=r.lot?[lotRows[Number(r.lot)-1]]:electrical?lotRows:[undefined];
    for(const lot of assigned){
     const qty=r.qty||lot?.[5]||'';
     values.push([r.criteria,r.item,r.condition,lot?.[1]||'','',qty,serial(r.start),r.days,'',serial(r.end),'','',r.shipping,'',r.remark]);
    }
   }
   const sheet=XLSX.utils.aoa_to_sheet(values.map(r=>[null,...r]));
   sheet['!cols']=[{wch:3},{wch:30},{wch:30},{wch:34},...Array.from({length:12},()=>({wch:17}))];
   sheet.C3.z='m/d';
   for(let i=firstSchedule;i<=values.length;i++){
    for(const col of ['H','K'])if(sheet[col+i]?.t==='n')sheet[col+i].z='m/d';
   }
   const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'REL Schedule');
   const code=meta.customer.trim().toUpperCase(),name=meta.title.replace(/[<>:"/\\|?*]/g,'_').slice(0,75);
   XLSX.writeFile(book,'Rel test plan for '+code+' - '+name+'.xlsx');
   status.textContent='REL 초안을 다운로드했습니다.';
  }catch(error){status.textContent='Excel 생성 실패: '+error.message;}
 };
}
if(typeof document!=='undefined')mount();
