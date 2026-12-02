const types = ['Precon', 'TC', 'UHAST', 'BHAST', 'HTST'];
const soakProfiles = {
  MSL3: "30°C / 60%RH / 192hrs",
  'MSL3a · 52hrs': "60°C / 60%RH / 52hrs",
  'MSL3a · 40hrs': "60°C / 60%RH / 40hrs",
  'MSL4a · 24hrs': "60°C / 60%RH / 24hrs",
  MSL4: "30°C / 60%RH / 96hrs"
};
const temperatures = {TCA: "-55°C~85°C", TCB: "-55°C~125°C"};
const defaults = {TC: [200,700,1000], UHAST: [96], HTST: [500,1000,1500]};
let recommend = () => undefined;
let customer = 'MTK';
export function setDurationRecommendation(lookup, selectedCustomer) {
  recommend = lookup;
  customer = selectedCustomer || 'MTK';
}

export function buildPlan(blocks, lotCount, workbook, lookup = recommend, code = customer) {
  const values = [[], ['Title'], ['Receive date'], ['Package Type'], ['PKG Size'], ['Lead Size'], ['Rel.#'], [],
    ['Change From'], ['Change To'], [], ['T0 Test result'],
    ['No','Device','Lot','Substrate','EMC','T0 Good','T0 Rel','Backup','Remark','AI No#','DHL#']];
  for (let i=1;i<=lotCount;i++) values.push([i]);
  values.push([], ['Report','Due date','Delay','Send to Cust','Approval']);
  const reportHeader = values.length;
  for (const label of ['Interim','Full Qual Rel','T1 sanity','Pre-MP SIT','T2 sanity']) values.push([label]);
  values.push([], ['Criteria','Rel item','Condition',"Assy' lot#",'FT lot#',"Q'ty",'Date in','Duration','Delay','Date out','Result','Status','Shipping','Fail mode','Remark']);
  const scheduleHeader = values.length;
  const formulas = new Map(), merges = [];
  const formula = (address,f,date=false) => formulas.set(address,{t:'n',f,...(date?{z:'m/d'}:{})});
  const merge = (column,first,last) => {
    if(last>first)merges.push(workbook.utils.decode_range(column+first+':'+column+last));
  };
  for(let i=reportHeader+1;i<=reportHeader+5;i++){
    formula('D'+i,'IF(ISNUMBER(C'+i+'),MAX(0,IF(ISNUMBER(E'+i+'),E'+i+',TODAY())-C'+i+'),"")');
  }
  let preconEnd;
  const ordered = [...blocks.filter(b=>b.type==='Precon'),...blocks.filter(b=>b.type!=='Precon')];
  for (const block of ordered) {
    const {type,withPrecon} = block;
    const criteria = type==='Precon' ? 'Pre condition' :
      ({TC:'Thermal Cycle',UHAST:'uHast'}[type]||type)+(withPrecon?' With Precon':' With out Precon');
    let startRef = withPrecon && type!=='Precon' ? preconEnd : '$C$3';
    const first = values.length+1;
    const step = (item,condition,days,shipping='',remark='',testSuffix='') => {
      const begin=values.length+1;
      const shownCondition=condition||'-';
      const recommended=lookup(code,item,condition) ?? lookup(code,item,shownCondition);
      const duration=Math.round(recommended??days);
      const count=testSuffix ? lotCount : 1;
      for(let index=0;index<count;index++){
        values.push([begin===first&&index===0?criteria:null,item,index===0?shownCondition:null,null,null,null,null,
          index===0?duration:null,null,null,null,null,shipping,null,remark]);
        if(testSuffix){
          const row=begin+index, lot='D'+(14+index), qty='H'+(14+index);
          formula('E'+row,'IF('+lot+'="","",'+lot+')');
          formulas.set('F'+row,{t:'str',f:'IF(E'+row+'="","",E'+row+'&"'+testSuffix+'")'});
          formula('G'+row,'IF('+qty+'="","",'+qty+')');
        }
      }
      formula('H'+begin,'IF(ISNUMBER('+startRef+'),'+startRef+',"")',true);
      formula('K'+begin,'IF(AND(ISNUMBER(H'+begin+'),ISNUMBER(I'+begin+')),H'+begin+'+I'+begin+'+N(J'+begin+'),"")',true);
      for(const col of ['D','H','I','J','K','M'])merge(col,begin,begin+count-1);
      startRef='K'+begin;
    };
    const shipping = direction => step('Shipment','',3,'() To '+direction,'DHL#');
    const sat = (item='SAT',direction='FGS') => step(item,'',3,'() To '+direction,item==='T0 SAT'?'DHL#':'');
    const tests = (label,suffix,mode='FT') => {
      for(const test of mode==='ET1 + ET2'?['ET1','ET2']:[mode])step(test+'('+label+')',test,4,'','',suffix);
    };
    if(type==='Precon'){
      step('T0 SAT','',3,'() Invoice receive','DHL#');
      step('TC',block.profile+' '+block.cycles+'cycle',1);
      step('Bake',block.bakeTemp+'°C '+block.bakeHours+'hrs',block.bakeHours/24);
      step('Soak',block.soak.split(' · ')[0]+' '+soakProfiles[block.soak],Number(soakProfiles[block.soak].match(/(\d+)hrs$/)[1])/24);
      step('Reflow',block.reflowTemp+'°C '+block.reflowCycles+'cycle',1);
      sat('Post MSL SAT');
      shipping('FT');
      const targets=ordered.filter(b=>b.type!=='Precon' && (b.withPrecon || b.type==='BHAST'));
      const suffixes={TC:'_TC',UHAST:'_UH',BHAST:'_BH',HTST:'_HT'};
      for(const target of targets) tests('MSL '+target.type,suffixes[target.type],block.test);
      if(!targets.length)tests('MSL','_MSL',block.test);
      shipping('Rel');
      preconEnd=startRef;
    } else if(type==='BHAST'){
      step('BHAST264','110°C/85%RH/1.1Vcc',11,'() To FGS');
      shipping('FT');tests('BHAST264','_BH');shipping('Rel');step('SAT','',3);
    } else {
      if(type==='HTST'&&!withPrecon)sat('T0 SAT','Rel');
      let previous=0;
      for(const point of block.points){
        const condition=type==='TC'?block.profile+' '+temperatures[block.profile]:block.condition;
        const item=type==='TC'?'TC'+point+' cycles':type==='UHAST'?'UHAST'+point+'hrs':'HTST'+point+' hrs';
        step(item,condition,(point-previous)/(type==='TC'?34:24));
        sat();
        shipping('FT');
        const label=type==='TC'?point+'X':type==='UHAST'?'uHAST'+point:point+'hrs';
        tests(label,{TC:'_TC',UHAST:'_UH',HTST:'_HT'}[type]);
        shipping('Rel');
        previous=point;
      }
    }
    merge('B',first,values.length);
  }
  const sheet=workbook.utils.aoa_to_sheet(values.map(row=>[null,...row]));
  for(const [address,cell] of formulas)sheet[address]=cell;
  for(const address of ['C3',...Array.from({length:5},(_,i)=>'C'+(reportHeader+i+1)),...Array.from({length:5},(_,i)=>'E'+(reportHeader+i+1))]){
    sheet[address]={t:'s',v:'',z:'m/d'};
  }
  sheet['!merges']=merges;
  sheet['!cols']=[3,30,28,31,19,21,13,13,12,10,13,15,13,24,18,24].map(wch=>({wch}));
  return {sheet, reportHeader, scheduleHeader};
}

function mount(){
  const form=document.getElementById('makerForm');
  if(!form)return;
  const palette=document.getElementById('makerPalette');
  const stack=document.getElementById('makerStack');
  const status=document.getElementById('makerStatus');
  const blocks=[];
  function button(parent,name,action){
    const element=document.createElement('button');
    element.type='button';element.textContent=name;element.onclick=action;parent.append(element);
    return element;
  }
  function field(parent,label,value,choices){
    const wrapper=document.createElement('label');
    wrapper.append(label);
    const control=document.createElement(choices?'select':'input');
    if(choices)for(const name of choices)control.add(new Option(name,name));
    else if(typeof value==='number'){control.type='number';control.required=true;control.min='1';control.step='1';}
    control.value=value;wrapper.append(control);parent.append(wrapper);
    return control;
  }
  function add(type){
    if(blocks.some(b=>b.type===type))return;
    const block={type,read:()=>({type})};
    blocks.push(block);
    const card=document.createElement('article');card.className='maker-block';
    const head=document.createElement('header'),title=document.createElement('h3');
    title.textContent=type;head.append(title);
    button(head,'삭제',()=>{blocks.splice(blocks.indexOf(block),1);card.remove();});
    const fields=document.createElement('div');fields.className='maker-fields';
    card.append(head,fields);stack.append(card);
    if(type==='Precon'){
      const profile=field(fields,'TC 조건','TCB',Object.keys(temperatures));
      const cycles=field(fields,'TC Cycle',3);
      const bakeTemp=field(fields,'Bake °C',125);
      const bakeHours=field(fields,'Bake 시간',24);
      const soak=field(fields,'Soak MSL','MSL3',Object.keys(soakProfiles));
      const reflowTemp=field(fields,'Reflow °C',260);
      const reflowCycles=field(fields,'Reflow Cycle',3);
      const test=field(fields,'전기 검사','FT',['FT','ET1','ET1 + ET2']);
      block.read=()=>({type,profile:profile.value,cycles:+cycles.value,bakeTemp:+bakeTemp.value,bakeHours:+bakeHours.value,
        soak:soak.value,reflowTemp:+reflowTemp.value,reflowCycles:+reflowCycles.value,test:test.value});
    }else if(type==='BHAST'){
      fields.textContent='BHAST264 → Shipment → FT → Shipment → SAT';
      block.read=()=>({type,withPrecon:blocks.some(b=>b.type==='Precon')});
    }else{
      const precon=field(fields,'Precon 적용',blocks.some(b=>b.type==='Precon')?'With Precon':'Without Precon',['With Precon','Without Precon']);
      const profile=type==='TC'?field(fields,'TC 조건','TCB',Object.keys(temperatures)):
        field(fields,'시험 조건',type==='UHAST'?'130°C/85%RH/230kPa':'150°C');
      const count=field(fields,'Readout 횟수',defaults[type].length);count.max='30';
      const readouts=document.createElement('div');readouts.className='maker-fields';card.append(readouts);
      let inputs=[];
      const update=()=>{
        const n=Number(count.value);
        if(!Number.isInteger(n)||n<1||n>30)return;
        const old=inputs.map(input=>input.value);
        readouts.replaceChildren();
        inputs=Array.from({length:n},(_,i)=>{
          const input=field(readouts,'Readout '+(i+1)+(type==='TC'?' · cycles':' · hrs'),defaults[type][i]??1);
          input.value=old[i]??defaults[type][i]??'';
          return input;
        });
      };
      count.oninput=update;update();
      block.read=()=>({type,withPrecon:precon.value==='With Precon',profile:profile.value,condition:profile.value,points:inputs.map(i=>+i.value)});
    }
  }
  for(const type of types){
    const element=button(palette,type,()=>add(type));element.draggable=true;
    element.ondragstart=event=>event.dataTransfer.setData('application/x-rel-criteria',type);
  }
  stack.ondragover=event=>{if(event.dataTransfer.types.includes('application/x-rel-criteria')){event.preventDefault();stack.classList.add('dragging');}};
  stack.ondragleave=event=>{if(!stack.contains(event.relatedTarget))stack.classList.remove('dragging');};
  stack.ondrop=event=>{event.preventDefault();stack.classList.remove('dragging');const type=event.dataTransfer.getData('application/x-rel-criteria');if(types.includes(type))add(type);};
  form.onsubmit=event=>{
    event.preventDefault();
    const plan=blocks.map(block=>block.read());
    if(!plan.length){status.textContent='Criteria를 추가하세요.';return;}
    if(plan.some(block=>block.withPrecon)&&!plan.some(block=>block.type==='Precon')){
      status.textContent='With Precon을 선택한 시험에는 Precon을 추가하세요.';return;
    }
    if(plan.some(block=>block.points?.some((value,index)=>value<=0||(index>0&&value<=block.points[index-1])))){
      status.textContent='Readout은 작은 값부터 순서대로 입력하세요.';return;
    }
    try {
      const {sheet}=buildPlan(plan,+form.elements.lotCount.value,XLSX);
      const book=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book,sheet,'REL_오명욱');
      XLSX.writeFile(book,'Rel test plan for '+customer+' - Draft.xlsx');
      status.textContent='REL 초안을 다운로드했습니다.';
    } catch(error){status.textContent='Excel 생성 실패: '+error.message;}
  };
}
if(typeof document!=='undefined') mount();
