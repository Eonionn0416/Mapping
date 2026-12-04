import { exposure, durationBasis } from './duration-trend.js?v=20261204-maker-quantity';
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
  const control=typeof document!=='undefined'?document.querySelector('#makerForm [name=makerCustomer]'):null;
  if(control){
    const previous=control.value;
    const choices=[...new Set([customer,...(lookup.customers||[])])];
    control.replaceChildren(...choices.map(code=>new Option(code,code)));
    control.value=choices.includes(previous)?previous:customer;
  }
}

export function buildPlan(blocks, lotCount, workbook, lookup = recommend, code = customer, options = {}) {
  const fullQual=options.mode!=='pre-mp', interim=options.interim!==false;
  const checkpoints=[];
  const unitsPerLot=Number(options.unitsPerLot)||0;
  const lotsFor=block=>Number(block.lotCount)||lotCount;
  let trendCount=0,fallbackCount=0;
  const t0LotCount=Math.max(lotCount,...blocks.map(lotsFor));
  const values = [[], ['Title'], ['Receive date'], ['Package Type'], ['PKG Size'], ['Lead Size'], ['Rel.#'], [],
    ['Change From'], ['Change To'], [], ['T0 Test result'],
    ['No','Device','Lot','Substrate','EMC','T0 Good','T0 Rel','Backup','Remark','AI No#','DHL#']];
  for (let i=1;i<=t0LotCount;i++) values.push([i]);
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
  const preconTargets=ordered.filter(b=>b.type!=='Precon' && (b.withPrecon || b.type==='BHAST'));
  for (const block of ordered) {
    const {type,withPrecon} = block;
    const criteria = type==='Precon' ? 'Pre condition' :
      ({TC:'Thermal Cycle',UHAST:'uHast'}[type]||type)+(withPrecon?' With Precon':' With out Precon');
    let startRef = withPrecon && type!=='Precon' ? preconEnd : '$C$3';
    const first = values.length+1;
    const preconLots=preconTargets.length?preconTargets.reduce((sum,target)=>sum+lotsFor(target),0):lotCount;
    const step = (item,condition,days,shipping='',remark='',testSuffix='',readoutInterval,stepLots=type==='Precon'?preconLots:lotsFor(block)) => {
      const begin=values.length+1;
      const shownCondition=condition||'-';
      const exposureInfo=exposure(item,condition,criteria),interval=readoutInterval??exposureInfo.interval;
      const basis=durationBasis(item,condition,criteria);
      const totalQty=unitsPerLot*stepLots;
      const estimate=(basis==='actual'||totalQty>0)?lookup.estimate?.(code,item,condition,criteria,totalQty,interval,exposureInfo.unit):null;
      const estimated=Number.isFinite(estimate?.hours);
      const duration=Math.round(estimated?estimate.hours/24:days);
      if(estimated)trendCount++;else fallbackCount++;
      const count=testSuffix ? stepLots : 1;
      const source=estimated?'Trend '+estimate.hours+'h · '+estimate.scope+' · '+estimate.method:'기본 소요 시간 · 완료 이력 없음';
      for(let index=0;index<count;index++){
        const qty=basis==='actual'||!unitsPerLot?null:testSuffix?unitsPerLot:totalQty;
        values.push([begin===first&&index===0?criteria:null,item,index===0?shownCondition:null,null,null,qty,null,
          index===0?duration:null,null,null,null,null,shipping,null,index===0?[remark,source].filter(Boolean).join(' · '):remark]);
        if(testSuffix){
          const row=begin+index, lot='D'+(14+index);
          formula('E'+row,'IF('+lot+'="","",'+lot+')');
          formulas.set('F'+row,{t:'str',f:'IF(E'+row+'="","",E'+row+'&"'+testSuffix+'")'});
        }
      }
      formula('H'+begin,'IF(ISNUMBER('+startRef+'),'+startRef+',"")',true);
      formula('K'+begin,'IF(AND(ISNUMBER(H'+begin+'),ISNUMBER(I'+begin+')),H'+begin+'+I'+begin+'+N(J'+begin+'),"")',true);
      for(const col of ['D','H','I','J','K','M'])merge(col,begin,begin+count-1);
      startRef='K'+begin;
    };
    const shipping = direction => step('Shipment','',3,'() To '+direction,'DHL#');
    const sat = (item='SAT',direction='FGS') => step(item,'',3,'() To '+direction,item==='T0 SAT'?'DHL#':'');
    const tests = (label,suffix,mode='FT',interval,stepLots) => {
      for(const test of mode==='ET1 + ET2'?['ET1','ET2']:[mode])step(test+'('+label+')',test,4,'','',suffix,interval,stepLots);
    };
    if(type==='Precon'){
      step('T0 SAT','',3,'() Invoice receive','DHL#');
      step('TC',block.profile+' '+block.cycles+'cycle',1);
      step('Bake',block.bakeTemp+'°C '+block.bakeHours+'hrs',block.bakeHours/24);
      step('Soak',block.soak.split(' · ')[0]+' '+soakProfiles[block.soak],Number(soakProfiles[block.soak].match(/(\d+)hrs$/)[1])/24);
      step('Reflow',block.reflowTemp+'°C '+block.reflowCycles+'cycle',1);
      sat('Post MSL SAT');
      shipping('FT');
      const targets=preconTargets;
      const suffixes={TC:'_TC',UHAST:'_UH',BHAST:'_BH',HTST:'_HT'};
      for(const target of targets) tests('MSL '+target.type,suffixes[target.type],block.test,undefined,lotsFor(target));
      if(!targets.length)tests('MSL','_MSL',block.test,undefined,lotCount);
      shipping('Rel');
      preconEnd=startRef;
    } else if(type==='BHAST'){
      step('BHAST264','110°C/85%RH/1.1Vcc',11,'() To FGS');
      shipping('FT');tests('BHAST264','_BH','FT',264);shipping('Rel');step('SAT','',3);
    } else {
      if(type==='HTST'&&!withPrecon)sat('T0 SAT','Rel');
      let previous=0;
      for(const point of block.points){
        const condition=type==='TC'?block.profile+' '+temperatures[block.profile]:block.condition;
        const item=type==='TC'?'TC'+point+' cycles':type==='UHAST'?'UHAST'+point+'hrs':'HTST'+point+' hrs';
        step(item,condition,(point-previous)/(type==='TC'?34:24),'','','',point-previous);
        sat();
        shipping('FT');
        const label=type==='TC'?point+'X':type==='UHAST'?'uHAST'+point:point+'hrs';
        tests(label,{TC:'_TC',UHAST:'_UH',HTST:'_HT'}[type],block.test||'FT',point-previous);
        shipping('Rel');
        checkpoints.push({type,withPrecon,first:previous===0,final:point===block.points.at(-1),ref:startRef});
        previous=point;
      }
    }
    merge('B',first,values.length);
  }
  const reportRefs=[
    interim?checkpoints.filter(p=>p.withPrecon&&p.first).map(p=>p.ref):null,
    fullQual?checkpoints.filter(p=>p.withPrecon&&p.final).map(p=>p.ref):null,
    fullQual?checkpoints.filter(p=>p.withPrecon&&p.first).map(p=>p.ref):null,
    !fullQual?checkpoints.filter(p=>p.final).map(p=>p.ref):null,
    !fullQual?checkpoints.filter(p=>p.final).map(p=>p.ref):null
  ];
  reportRefs.forEach((refs,index)=>{
    const row=reportHeader+index+1;
    if(refs===null){values[row-1][1]='N/A';formulas.delete('D'+row);return;}
    if(refs.length){
      const list=refs.join(',');
      formula('C'+row,`IF(COUNT(${list})=${refs.length},IF(MIN(${list})>0,MAX(${list}),""),"")`,true);
    }
  });
  const sheet=workbook.utils.aoa_to_sheet(values.map(row=>[null,...row]));
  for(const [address,cell] of formulas)sheet[address]=cell;
  for(const address of ['C3',...Array.from({length:5},(_,i)=>'E'+(reportHeader+i+1))]){
    sheet[address]={t:'s',v:'',z:'m/d'};
  }
  sheet['!merges']=merges;
  sheet['!cols']=[2,24,14,23,10,8,8,8,7,8,8,7,7,16,9,23].map(wch=>({wch}));
  return {sheet, reportHeader, scheduleHeader, t0LotCount, trendCount, fallbackCount};
}

export async function styleReport(bytes, plan, lotCount, zipLibrary = JSZip){
  const zip=await zipLibrary.loadAsync(bytes);
  const sheetPath='xl/worksheets/sheet1.xml', stylePath='xl/styles.xml';
  const parser=new DOMParser(), serializer=new XMLSerializer();
  const [sheetDoc,styleDoc]=await Promise.all([sheetPath,stylePath].map(async path=>
    parser.parseFromString(await zip.file(path).async('string'),'application/xml')));
  const node=(doc,name,attrs={})=>{
    const result=doc.createElementNS(doc.documentElement.namespaceURI,name);
    for(const [key,value] of Object.entries(attrs))result.setAttribute(key,value);
    return result;
  };
  function appendStyle(name,element){
    const parent=styleDoc.getElementsByTagName(name)[0];
    const id=parent.children.length;
    parent.append(element);parent.setAttribute('count',id+1);
    return id;
  }
  const boldFont=node(styleDoc,'font');
  boldFont.append(node(styleDoc,'b'),node(styleDoc,'sz',{val:11}),node(styleDoc,'name',{val:'Calibri'}));
  const bold=appendStyle('fonts',boldFont);
  const fill=node(styleDoc,'fill'), pattern=node(styleDoc,'patternFill',{patternType:'solid'});
  pattern.append(node(styleDoc,'fgColor',{rgb:'FFFFFF00'}),node(styleDoc,'bgColor',{indexed:64}));
  fill.append(pattern);
  const yellow=appendStyle('fills',fill);
  const styles=new Map(), borders=new Map();
  const getStyle=(base,edges,header,highlight,center)=>{
    const key=JSON.stringify([base,edges,header,highlight,center]);
    if(styles.has(key))return styles.get(key);
    const edgeKey=edges.join(',');
    if(!borders.has(edgeKey)){
      const border=node(styleDoc,'border');
      ['left','right','top','bottom','diagonal'].forEach((name,i)=>{
        const side=node(styleDoc,name,edges[i]?{style:edges[i]}:{});
        if(edges[i])side.append(node(styleDoc,'color',{rgb:'FF000000'}));
        border.append(side);
      });
      borders.set(edgeKey,appendStyle('borders',border));
    }
    const xf=styleDoc.getElementsByTagName('cellXfs')[0].children[base].cloneNode(true);
    xf.setAttribute('borderId',borders.get(edgeKey));xf.setAttribute('applyBorder',1);
    if(header){xf.setAttribute('fontId',bold);xf.setAttribute('applyFont',1);}
    if(highlight){xf.setAttribute('fillId',yellow);xf.setAttribute('applyFill',1);}
    if(center){xf.setAttribute('applyAlignment',1);xf.append(node(styleDoc,'alignment',{horizontal:'center',vertical:'center'}));}
    const id=appendStyle('cellXfs',xf);styles.set(key,id);return id;
  };
  sheetDoc.getElementsByTagName('sheetView')[0]?.setAttribute('showGridLines','0');
  const sheetData=sheetDoc.getElementsByTagName('sheetData')[0];
  const rows=new Map([...sheetData.children].map(row=>[Number(row.getAttribute('r')),row]));
  for(const [start,end,last] of [[13,13+lotCount,11],[plan.reportHeader,plan.reportHeader+5,5],
    [plan.scheduleHeader,Number(plan.sheet['!ref'].match(/\d+$/)[0]),15]]){
    for(let r=start;r<=end;r++){
      const row=rows.get(r);
      if(!row)continue;
      const cells=new Map([...row.children].map(cell=>[cell.getAttribute('r'),cell]));
      for(let c=1;c<=last;c++){
        const address=String.fromCharCode(65+c)+r;
        const cell=cells.get(address)??node(sheetDoc,'c',{r:address});
        const merged=plan.sheet['!merges'].find(m=>m.s.c===c&&m.s.r<=r-1&&m.e.r>=r-1);
        const criteriaStart=start===plan.scheduleHeader&&r>start&&Boolean(plan.sheet['B'+r]?.v);
        const edges=[c===1?'medium':'thin',c===last?'medium':'thin',
          merged&&merged.s.r!==r-1?'':r<=start+1||criteriaStart?'medium':'thin',
          merged&&merged.e.r!==r-1?'':r===end||r===start?'medium':'thin'];
        const shipping=c===13&&start===plan.scheduleHeader&&/^\(\)\s*To\b/i.test(plan.sheet[address]?.v??'');
        cell.setAttribute('s',getStyle(Number(cell.getAttribute('s')||0),edges,r===start,shipping,
          start===plan.reportHeader||(start===plan.scheduleHeader&&r>start&&(c===1||(c>=7&&c<=10)))));
        row.append(cell);
      }
    }
  }
  zip.file(sheetPath,serializer.serializeToString(sheetDoc));
  zip.file(stylePath,serializer.serializeToString(styleDoc));
  return zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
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
      const description=document.createElement('span');
      description.textContent='BHAST264 → Shipment → FT → Shipment → SAT';fields.append(description);
      block.read=()=>({type,withPrecon:blocks.some(b=>b.type==='Precon')});
    }else{
      const precon=field(fields,'Precon 적용',blocks.some(b=>b.type==='Precon')?'With Precon':'Without Precon',['With Precon','Without Precon']);
      const profile=type==='TC'?field(fields,'TC 조건','TCB',Object.keys(temperatures)):
        field(fields,'시험 조건',type==='UHAST'?'130°C/85%RH/230kPa':'150°C');
      const count=field(fields,'Readout 횟수',defaults[type].length);count.max='30';
      const test=field(fields,'전기 검사','FT',['FT','ET1','ET1 + ET2']);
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
      block.read=()=>({type,withPrecon:precon.value==='With Precon',profile:profile.value,condition:profile.value,test:test.value,points:inputs.map(i=>+i.value)});
    }
    if(type!=='Precon'){
      const lotOverride=field(fields,'Criteria Lot 수',1);
      lotOverride.required=false;lotOverride.max='100';lotOverride.value='';lotOverride.placeholder='기본 Lot 수';
      const read=block.read;
      block.read=()=>({...read(),lotCount:Number(lotOverride.value)||undefined});
    }
  }
  for(const type of types){
    const element=button(palette,type,()=>add(type));element.draggable=true;
    element.ondragstart=event=>event.dataTransfer.setData('application/x-rel-criteria',type);
  }
  stack.ondragover=event=>{if(event.dataTransfer.types.includes('application/x-rel-criteria')){event.preventDefault();stack.classList.add('dragging');}};
  stack.ondragleave=event=>{if(!stack.contains(event.relatedTarget))stack.classList.remove('dragging');};
  stack.ondrop=event=>{event.preventDefault();stack.classList.remove('dragging');const type=event.dataTransfer.getData('application/x-rel-criteria');if(types.includes(type))add(type);};
  form.onsubmit=async event=>{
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
      const lotCount=+form.elements.lotCount.value;
      const unitsPerLot=+form.elements.unitsPerLot.value;
      const chosenCustomer=form.elements.makerCustomer.value||customer;
      const report=buildPlan(plan,lotCount,XLSX,recommend,chosenCustomer,{
        mode:form.elements.reportMode.value,interim:form.elements.interim.checked,unitsPerLot
      });
      const book=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book,report.sheet,'REL_오명욱');
      const blob=await styleReport(XLSX.write(book,{type:'array',bookType:'xlsx'}),report,report.t0LotCount);
      const url=URL.createObjectURL(blob), link=document.createElement('a');
      link.href=url;link.download='Rel test plan for '+chosenCustomer+' - Draft.xlsx';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      status.textContent='REL 초안 다운로드 · Trend 계산 '+report.trendCount+'개 · 기본 소요 시간 '+report.fallbackCount+'개';
    } catch(error){status.textContent='Excel 생성 실패: '+error.message;}
  };
}
if(typeof document!=='undefined') mount();
