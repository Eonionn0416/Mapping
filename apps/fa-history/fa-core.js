(function(root){
'use strict';
const text=v=>String(v??'').replace(/\u00a0/g,' ').trim(),norm=v=>text(v).toUpperCase().replace(/\s+/g,''),key=v=>norm(v).replace(/[^A-Z0-9가-힣]/g,''),clone=v=>JSON.parse(JSON.stringify(v));
const TESTS=['Re Assy OS','Visual inspection','X-Ray','3D X-Ray','IV Curve Trace','SAT','DFA','RC','CA'];
const dfaMethods=new Set(['PLAP','PLAPSEM','DECAP','DECAPSEM','XSECTION','XSECTIONSEM','FIB','FIBEDX','DIELEVELVISUAL','DIELEVELIV']);
const satMethods=new Set(['SAT','SAM','SATSAM','TSCAN','CSCAN']);
function unitResults(unit){
 const results={},dfa=[],sat=[],visual=[];
 for(const [name,value] of Object.entries(unit.results||{})){
  if(!text(value))continue;
  const type=key(name);
  if(type==='DFA'||dfaMethods.has(type))dfa.push({name,value:text(value)});
  else if(satMethods.has(type))sat.push(...text(value).split(/\n|\s+\/\s+/));
  else if(['EVI','EXTERNALVISUAL','VISUALINSPECTION'].includes(type))visual.push(text(value));
  else results[name]=value;
 }
 if(dfa.length)results.DFA=[...new Map(dfa.map(({name,value})=>[value,dfa.length===1||name==='DFA'?value:name+': '+value])).values()].join('\n');
 if(sat.length)results.SAT=[...new Set(sat)].join(' / ');
 if(visual.length)results['Visual inspection']=[...new Set(visual)].join('\n');
 return results;
}
const UNIT_DETAILS=['Test name','Ball','MK line','Wafer No','Wafer X','Wafer Y'];
function unitDetailHeader(value){
 const name=key(value);
 if(/^MKLINE(?:\d|$)/.test(name)||name==='MARKINGLINE')return 'MK line';
 if(name==='WAFERID')return 'Wafer No';
 if(name==='WAFERCOL')return 'Wafer X';
 if(name==='WAFERROW')return 'Wafer Y';
 return UNIT_DETAILS.find(header=>key(header)===name);
}
function unitDetail(unit,header){
 const results=unit.results||{};
 const entry=Object.entries(results).find(([name,value])=>unitDetailHeader(name)===header&&text(value));
 const mappingKey={'Wafer No':'waferId','Wafer X':'waferX','Wafer Y':'waferY'}[header];
 return entry?.[1]??(mappingKey?unit.mapping?.[mappingKey]:'')??'';
}
function lots(value){
 const source=text(value);
 const legacy=source.match(/\b[A-Z][A-Z0-9_-]*\d[A-Z0-9_-]*\.\d+(?:[-_][A-Z0-9]+|[A-Z]+)*(?:\s+[A-Z0-9]+(?:[-_][A-Z0-9]+)*(?=\s*(?:[,;\r\n()]|$)))?/gi)||[];
 const compactIds=source.split(/[,;\r\n]+/).map(text).filter(part=>/^(?:[A-Z]\d{7,8}|\d{7,8})$/i.test(part));
 return [...new Set([...legacy,...compactIds].map(norm))];
}
const explicitLots=value=>[...new Set(text(value).split(/[,;/\r\n]+/).map(norm).filter(Boolean))];
const binKey=v=>{const m=norm(v).match(/^(?:HBIN|HB|BIN|B)(\d+)(\([A-Z0-9]+\))?$/);return m?'B'+Number(m[1])+(m[2]||''):norm(v)==='JAM'?'JAM':'';};
function excelDate(v,X){if(typeof v==='number'){const d=X.SSF.parse_date_code(v);return d?`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`:'';}return text(v).slice(0,10);}
function summaryValues(s){const number=v=>v!==''&&v!=null&&Number.isFinite(Number(v));if(s.reported||!number(s.input)||!number(s.fail))return s;const good=number(s.good)?s.good:Number(s.input)-Number(s.fail);return {...s,good,yield:number(s.yield)?s.yield:Number(s.input)>0?good/Number(s.input):''};}
function requestFilename(record,extension='xlsx'){
 const date=/^20(\d{2})-(\d{2})-(\d{2})$/.exec(record.date||'');
 const qty=text(record.sampleQtyText).match(/\d[\d,]*/)?.[0].replace(/,/g,'')||record.units.length;
 return `FA Req_${date?date.slice(1).join(''):'YYMMDD'}_${record.devices[0]||'Device'}_lot.${record.lots[0]||'Lot'}(${record.mode||'FA'})_${qty}ea.${extension}`.replace(/[\\/:*?"<>|]/g,'_');
}
const lotHeaders=['LOTID','LOTNO','LOT','LOTNUMBER','대상LOT','FA대상LOT'];
const deviceHeaders=['DEVICE','DEVICENAME','CUSTDEVICE','DEVICENO','DEVICENUMBER'];
const unitHeaders=['UNIT','UNITNO','UNITNUMBER','SAMPLENO','SAMPLEID'];
const pinHeaders=['FAILPIN','FAILPINS','FAILPINNO','FAILPININFORMATION'];
const requestLabels={
 customer:['CUSTOMER','CUSTOMERNAME','고객','고객사'],devices:deviceHeaders,lots:lotHeaders,
 date:['요청일자','요청일','REQUESTDATE','FAREQUESTDATE'],
 sampleQty:['FA의뢰SAMPLE수량','SAMPLE수량','SAMPLEQTY','SAMPLEQUANTITY','시료수량'],
 department:['요청부서','REQUESTDEPARTMENT','DEPARTMENT'],requester:['요청담당자','REQUESTER'],
 sampleDate:['SAMPLE전달일자','SAMPLE발송일자','SAMPLEDELIVERYDATE'],
 background:['FAILUREHISTORYBACKGROUND','FAILUREHISTORY','BACKGROUND'],relCondition:['RELCONDITION'],
 failureOrigin:['FAILUREORIGIN'],failMode:['FAILMODE'],pinInformation:['FAILPININFORMATION'],
 pcbVendor:['PCBBENDER','PCBVENDOR'],shipping:['SHIPPINGSTATE'],failRate:['FAILRATE'],
 processIssue:['PROCESSISSUE사항','PROCESSISSUE'],remark:['REMARKDUEDATEETC','REMARK']
};
function requestValues(rows,merges){
 const values={},labels=new Map(Object.entries(requestLabels).flatMap(([name,keys])=>keys.map(k=>[k,name])));
 for(const [r,row] of rows.entries()){
  const keys=row.map(key);
  const table=keys.some(k=>lotHeaders.includes(k))&&keys.some(k=>['INQTY','QTYIN','INPUTQTY','RCVQTY'].includes(k));
  const units=keys.some(k=>unitHeaders.includes(k))&&keys.some(k=>pinHeaders.includes(k));
  const start=table?keys.findIndex(k=>deviceHeaders.includes(k)||lotHeaders.includes(k)):units?keys.findIndex(k=>unitHeaders.includes(k)):row.length;
  for(let c=0;c<start;c++){
   if(typeof row[c]!=='string')continue;
   const [label,...inline]=row[c].split(/[:：]/),name=labels.get(key(label));
   if(!name||Object.hasOwn(values,name))continue;
   if(inline.length&&text(inline.join(':'))){values[name]=inline.join(':');continue;}
   const span=merges.find(merge=>merge.s.r===r&&merge.s.c===c);
   const next=(span?.e.c??c)+1;
   for(let i=next;i<Math.min(start,next+3);i++){
    if(!text(row[i]))continue;
    if(!labels.has(keys[i])&&!/^<.*>$/.test(text(row[i])))values[name]=row[i];
    break;
   }
  }
 }
 return values;
}
const unitCode=value=>text(value).match(/^(?:UNIT\s*#?\s*)?#?\s*([A-Z]*\d+[A-Z]*)$/i)?.[1].toUpperCase()||'';
function read(w,X,file){
 const choices=w.SheetNames.filter(name=>!/예시|example|^FA Unit Link$/i.test(name)&&w.Sheets[name]?.['!ref']).map(name=>{
  const s=w.Sheets[name],rows=X.utils.sheet_to_json(s,{header:1,range:0,defval:'',blankrows:true});
  const values=requestValues(rows,s['!merges']||[]);
  const confidence=['customer','devices','lots','date','sampleQty'].filter(k=>text(values[k])).length;
  return {name,s,rows,values,confidence};
 }).sort((a,b)=>b.confidence-a.confidence);
 const selected=choices[0];
 if(!selected)throw Error('FA 요청서 시트를 찾지 못했습니다.');
 const {name,s,rows,values}=selected,warnings=[];
 const formKeys=['department','requester','sampleDate','background','relCondition','failureOrigin','failMode','pinInformation','pcbVendor','shipping','failRate','processIssue','remark'];
 const fields=Object.fromEntries(formKeys.map(k=>[k,k==='sampleDate'?excelDate(values[k],X):text(values[k])]));
 const mode=([fields.remark,file].map(value=>value.match(/(?:^|[^A-Z0-9])(NDFA|DFA)(?=$|[^A-Z0-9])/i)?.[1]).find(Boolean)||'').toUpperCase();
 const record={schema:1,customer:text(values.customer),devices:text(values.devices).split(/[,;\r\n]+/).map(text).filter(Boolean),lots:explicitLots(values.lots),date:excelDate(values.date,X),sampleQtyText:text(values.sampleQty),mode,status:'Requested',fields,summaries:[],units:[],warnings,sourceFile:file,sourceSheet:name,sourceCells:Object.fromEntries(Object.entries(s).filter(([a,c])=>!a.startsWith('!')&&(c.v!==undefined||c.f)).map(([a,c])=>[a,c.f?'='+c.f:c.v]))};
 const explicitTotals=w.Sheets['FA Unit Link']?.O2?.v||'';
 const reportedRows=new Set(String(explicitTotals).split(',').filter(Boolean).map(Number));
 for(let r=0;r<rows.length;r++){
  const a=rows[r],k=a.map(key),lotCol=k.findIndex(x=>lotHeaders.includes(x)),inputCol=k.findIndex(x=>['INQTY','QTYIN','RCVQTY','INPUTQTY'].includes(x));
  if(lotCol<0||inputCol<0)continue;
  for(let j=r+1;j<rows.length;j++){
   const b=rows[j],id=explicitLots(b[lotCol])[0];if(!id){if(b.some(x=>text(x)))break;continue;}
   const result={device:'',lot:id,flow:'',des:'',retest:'',input:'',good:'',fail:'',yield:'',bins:{},binRates:{},extra:{},...(reportedRows.has(record.summaries.length+1)?{reported:true}:{})};
   const deviceCol=k.findIndex(value=>deviceHeaders.includes(value));
   a.forEach((h,c)=>{if(c<Math.min(deviceCol<0?lotCol:deviceCol,lotCol)||!text(h)||/^B(?:IN)?\d*RATE$/.test(key(h)))return;const z=key(h),value=b[c]??'',bin=binKey(h);if(bin)result.bins[bin]=value;else if(['DEVICE','CUSTDEVICE','DEVICENO'].includes(z))result.device=text(value);else if(['FLOW','PROCESS','공정'].includes(z))result.flow=text(value);else if(['DES','DESCRIPTION'].includes(z))result.des=text(value);else if(z==='RETEST')result.retest=text(value);else if(c===inputCol)result.input=value;else if(z==='GOOD')result.good=value;else if(z==='FAIL')result.fail=value;else if(z==='YIELD')result.yield=value;else if(c!==lotCol)result.extra[text(h)]=value;});
   if(result.good===''&&result.bins.B1!==undefined)result.good=result.bins.B1;
   if(result.reported)a.forEach((h,c)=>{const rate=/^(?:B|BIN)(\d+)RATE$/.exec(key(h));if(rate&&b[c]!==''&&b[c]!=null)result.binRates['B'+Number(rate[1])]=b[c];});
   record.summaries.push(summaryValues(result));
  }
 }
 // Historical unit tables: keep pins and all existing analysis columns; never infer FA conclusions.
 for(let r=0;r<rows.length;r++){
  const a=rows[r],k=a.map(key),uc=k.findIndex(x=>unitHeaders.includes(x)),pc=k.findIndex(x=>pinHeaders.includes(x));if(pc<0)continue;
  if(uc>=0){
   const modes=k.flatMap((value,c)=>value==='FAILMODE'?[c]:[]);
   const stripCol=k.findIndex(value=>value==='STRIPNO'||value==='STRIPID');
   const stripX=k.indexOf('X',stripCol+1),stripY=k.indexOf('Y',stripCol+1);
   for(let j=r+1;j<rows.length;j++){
    const b=rows[j],label=unitCode(b[uc]);
    if(!label){if(text(b[uc]))break;continue;}
    const results={},mode=modes.map(c=>text(b[c])).filter(Boolean).join(' / ');
    const lotColumn=k.findIndex((value,c)=>c>uc&&lotHeaders.includes(value));
    a.forEach((h,c)=>{
     if(c<=uc||c===pc||c===lotColumn||modes.includes(c)||['STRIPNO','STRIPID','X','Y'].includes(key(h))||!text(h)||!text(b[c]))return;
     const title=unitDetailHeader(h)||TESTS.find(t=>key(t)===key(h))||text(h);
     const column=Object.hasOwn(results,title)?title+' ('+X.utils.encode_col(c)+')':title;
     results[column]=text(b[c]);
    });
    const qty=Number(text(values.sampleQty).match(/^\d+/)?.[0]);
    const stripPosition={stripId:text(b[stripCol]),x:stripCol<0?'':text(b[stripX]),y:stripCol<0?'':text(b[stripY])};
    const hasStrip=Object.values(stripPosition).some(Boolean);
    if(qty>0&&Number(label)>qty&&!mode&&!text(b[pc])&&!Object.keys(results).length&&!hasStrip)continue;
    record.units.push({id:'source-'+(j+1),sourceUnit:'UNIT#'+label,lot:norm(b[lotColumn])||(record.lots.length===1?record.lots[0]:''),failPin:text(b[pc]),failMode:mode,results,...(hasStrip?{stripPosition}:{})});
   }
  }
  else {const lc=k.findIndex(x=>['LOT','LOTID','LOTNO'].includes(x)),qc=k.findIndex(x=>['수량','QTY','QUANTITY'].includes(x));if(lc<0)continue;
   for(let j=r+1;j<rows.length;j++){const b=rows[j],id=explicitLots(b[lc])[0];if(!id){if(b.some((x,c)=>c<pc&&text(x)))break;continue;}const qty=Math.max(1,Number(b[qc])||1);for(let q=0;q<qty;q++)record.units.push({id:'source-'+(j+1)+'-'+q,sourceUnit:'UNIT#'+(q+1),lot:id,failPin:text(rows[j+q]?.[pc]).replace(/^\d+\.\s*/,''),results:{}});}
  }
 }
 if(w.Sheets['FA Unit Link']){const link=X.utils.sheet_to_json(w.Sheets['FA Unit Link'],{header:1,defval:''}),used=new Set();for(const r of link.slice(1)){const code=unitCode(r[0]),u=code&&record.units.find(u=>!used.has(u)&&unitCode(u.sourceUnit)===code);if(!u)continue;used.add(u);if(text(r[1]))u.lot=norm(r[1]);if(text(r[13])){try{const p=JSON.parse(r[13]);if(p.manual&&p.rule?.x?.includes(p.x)&&p.rule?.y?.includes(p.y))u.manualPosition={...p,unit:u.id};}catch{}}}}
 const requested=lots(fields.remark),sampleLots=[...new Set(record.units.map(u=>u.lot).filter(Boolean))],primary=record.lots.slice();
 if(requested.length)record.lots=requested;else if(sampleLots.length)record.lots=sampleLots;
 if(!record.lots.length)record.lots=[...new Set(record.summaries.map(s=>s.lot))];
 if(!record.devices.length)record.devices=[...new Set(record.summaries.map(s=>s.device).filter(Boolean))];
 if(requested.length){if(primary.some(l=>!requested.includes(l)))warnings.push('본문 Lot과 Remark의 FA 대상 Lot이 다릅니다. Remark를 우선 적용했습니다.');record.units=record.units.filter(u=>!u.lot||requested.includes(u.lot));}
 if(record.lots.length===1)record.units.forEach(u=>{if(!u.lot)u.lot=record.lots[0];});
 const qty=Number((record.sampleQtyText.match(/\d+/)||[])[0]);if(qty&&record.units.length!==qty)warnings.push(`의뢰 수량 ${qty}개 / 대상 Unit 표 ${record.units.length}개: 원본 확인 필요`);
 const filenameQty=file.match(/(\d+)\s*ea/i);if(filenameQty&&qty&&Number(filenameQty[1])!==qty)warnings.push(`파일명 ${filenameQty[1]}ea / 문서 내부 ${qty}ea: 대상 Unit 확인 필요. 원본 표를 보존했습니다.`);
 const filenameDate=file.match(/(?:^|_)(20\d{2})[_-](\d{2})[_-](\d{2})(?=_)/);
 const shortDate=file.match(/^FA Req_(\d{2})(\d{2})(\d{2})(?=_)/i);
 const namedDate=filenameDate?filenameDate.slice(1).join('-'):shortDate?'20'+shortDate.slice(1).join('-'):'';
 if(namedDate&&record.date&&namedDate!==record.date)warnings.push('파일명 날짜와 문서 내부 요청 일자가 다릅니다. 문서 내부 날짜를 저장했습니다.');
 if(!record.devices.length||!record.lots.length)throw Error(file+': Device / Lot을 찾지 못했습니다. 기본양식은 이력으로 등록하지 않습니다.');
 record.originalFile=file;
 record.sourceFile=requestFilename(record,file.toLowerCase().endsWith('.xls')?'xls':'xlsx');
 return record;
}
function requestColumns(sourceCells){
 const cells=Object.entries(sourceCells||{});
 const unitHeader=cells.find(([address,value])=>{
  const match=address.match(/^([A-Z]+)(\d+)$/);
  return match&&key(value)==='UNIT'&&cells.some(([a,v])=>a.endsWith(match[2])&&a.match(/\d+$/)?.[0]===match[2]&&key(v)==='FAILPIN');
 });
 if(!unitHeader)return new Set();
 const [,col,row]=unitHeader[0].match(/^([A-Z]+)(\d+)$/);
 return new Set(cells.flatMap(([address,value])=>{
  const m=address.match(/^([A-Z]+)(\d+)$/);
  return m&&m[2]===row&&(m[1].length<col.length||m[1].length===col.length&&m[1]<col)?[key(value)]:[];
 }));
}
function stripAxis(value){
 const end=norm(value);
 if(/^\d+$/.test(end)&&Number(end)>=1&&Number(end)<=100)return Array.from({length:Number(end)},(_,i)=>String(i+1));
 if(/^[A-Z]$/.test(end))return Array.from({length:end.charCodeAt(0)-64},(_,i)=>String.fromCharCode(65+i));
 throw Error('X / Y는 1~100 또는 A~Z의 마지막 값을 입력하세요.');
}
function orderedUnits(units){return units.map((u,i)=>{const code=unitCode(u.sourceUnit);return {...u,number:code?(/^\d+$/.test(code)?Number(code):code):u.number||i+1};});}
const bins=record=>[...new Set(record.summaries.flatMap(s=>[...Object.keys(s.bins||{}),...Object.keys(s.binRates||{})]))].sort((a,b)=>(Number(a.slice(1))||Infinity)-(Number(b.slice(1))||Infinity));
const matches=(r,q)=>!q||norm([r.customer,r.devices.join(' '),r.lots.join(' '),r.sourceFile,r.mode,r.status,r.fields?.background].join(' ')).includes(norm(q));
const api={text,norm,key,lots,binKey,read,requestFilename,requestColumns,stripAxis,orderedUnits,bins,matches,TESTS,UNIT_DETAILS,unitDetailHeader,unitDetail,unitResults,summaryValues,clone};root.FACore=api;if(typeof module!=='undefined')module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
