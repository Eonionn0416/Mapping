const pdfBase = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/';
const backgroundHeading = /^(?:background|failure\s+history|problem\s+description|问题描述|問題描述|분석\s*배경)(?=\s*[:：]|$)/i;
const summaryHeading = /^(?:(?:fa\s+|failure\s+analysis\s+|analysis\s+)?sum(?:mary)?|fa\s*分析|分析总结|분석\s*(?:요약|결과)|conclusions?)(?=\s*[:：]|$)/i;
const maxSection = 24000;

function pageLines(items) {
 const lines = [];
 for (const item of items) {
  if (!item.str?.trim()) continue;
  const [, , , , x, y] = item.transform;
  let line = lines.find(row => Math.abs(row.y - y) < 2.5);
  if (!line) lines.push(line = {y, items:[]});
  line.items.push({x, end:x + item.width, text:item.str.trim()});
 }
 return lines.sort((a,b)=>b.y-a.y).map(({y,items})=>{
  let previous;
  const parts=items.sort((a,b)=>a.x-b.x).map(part=>{
   const gap=previous?part.x-previous.end:Infinity;
   if(previous&&gap<=12){
    const connected=gap<1.5&&(/[-_]$/.test(previous.text)||/^[-_]/.test(part.text));
    previous.text+=(connected?'':' ')+part.text;
    previous.end=part.end;
    return null;
   }
   part={...part};
   previous=part;
   return part;
  }).filter(Boolean);
  return {y,parts,text:parts.map(part=>part.text).join('  |  ')};
 });
}

function sectionText(pages, heading, stop) {
 return pages.flatMap((lines,index)=>{
  const start=lines.findIndex(line=>heading.test(line));
  if (start < 0) return [];
  const first=lines[start].replace(heading,'').replace(/^\s*[:：]\s*/,'').trim();
  const following=lines.slice(start+1);
  const end=following.findIndex(line=>stop.test(line));
  const content=[first,...(end<0?following:following.slice(0,end))].filter(Boolean);
  return content.length ? ['[p. '+(index+1)+']\n'+content.join('\n')] : [];
 }).join('\n\n').slice(0,maxSection);
}

export function extractReport(pages) {
 const positioned=pages.map((lines,index)=>Object.assign(lines.filter(line=>{
  const text=typeof line==='string'?line:line.text;
  return text.trim()&&text!==String(index+1)&&!/(?:stats\s*chippac|jcet\s*group)\s+confidential/i.test(text);
 }),{grid:lines.grid}));
 const clean=positioned.map(lines=>lines.map(line=>typeof line==='string'?line:line.text));
 const cover = (clean[0]||[]).join(' ');
 const reportNo = cover.match(/\bFA\s*#\s*([\w-]+(?:\s*\(\s*rev\.?\s*[\w.-]+\s*\))?)/i)?.[1]||'';
 const date=reportDate(cover);
 const details=positioned.filter(isBackgroundPage);
 const background=sectionText(clean,backgroundHeading,summaryHeading)||
  details.map(page=>page.map(line=>line.text).join('\n')).join('\n\n').slice(0,maxSection);
 return {
  reportNo,date,background,
  summary:sectionText(clean,summaryHeading,backgroundHeading),
  labels:backgroundCells(details),
  ...(positioned.some(page=>page.some(line=>line.parts))?{tables:reportTables(positioned)}:{})
 };
}

const labelKey=value=>value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9가-힣\p{Script=Han}]/gu,'');
const fieldsFor = {
 customer:['customer','customername','고객','客户'],device:['device','deviceno','devicename','partno','dut','custlotdevice','고객device'],
 lots:['lot','lots','lotno','lotid','lotnumber','lotnos','internal lot no','assylotno','대상lot'],
 qty:['sampleqty','samplequantity','시료수량','样品数量'],
 date:['submitdate','requestdate','farequestdate','요청일자'],
 requester:['requesterdept','requester','요청담당자'],department:['dept','department','요청부서'],
 history:['failurehistory','failurebackground','problem description','분석배경'],
 origin:['failureorigin','failorigin'],mode:['failmode','failuremode'],rate:['failrate','failurerate'],
 analysis:['analysistype','fatype','분석구분'],condition:['relcondition']
};
const aliases=new Map(Object.entries(fieldsFor).flatMap(([field,labels])=>labels.map(label=>[labelKey(label),field])));
function isBackgroundPage(lines){
 if(lines.some(line=>backgroundHeading.test(line.text||'')))return true;
 const fields=new Set(lines.flatMap(line=>(line.parts||[]).map(part=>aliases.get(labelKey(part.text)))));
 return fields.has('device')&&fields.has('lots')&&(fields.has('customer')||fields.has('qty'));
}
const reportDate=value=>{
 const numeric=value.match(/\b(20\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\b/)||
  value.match(/\b(20\d{2})(\d{2})(\d{2})\b/);
 const english=value.match(/\b([a-z]{3})[a-z]*\.?\s*\.?\s*(\d{1,2})[.,]?\s+(20\d{2})\b/i);
 const date=numeric?numeric.slice(1):english&&[english[3],['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(english[1].toLowerCase())+1,english[2]];
 if(!date)return '';
 const [year,month,day]=date.map(Number),iso=new Date(Date.UTC(year,month-1,day));
 return month===iso.getUTCMonth()+1&&day===iso.getUTCDate()?iso.toISOString().slice(0,10):'';
};

const center=part=>(part.x+part.end)/2;
const summaryColumn={
 device:'device',jobname:'flow',flow:'flow',lotnumber:'lot',lotno:'lot',lotid:'lot',
 qtyin:'input',qtyout:'fail',ftyield:'yield'
};
const unitColumn={
 lot:'lot',lotno:'lot',lotid:'lot',lotnumber:'lot',sn:'number',no:'number',unit:'number',unitno:'number',
 serialno:'number',sampleno:'number',failmode:'failMode',failuremode:'failMode',failpin:'failPin',
 '2did':'2DID',tdr:'TDR',testname:'Test name',ball:'Ball',mkline:'MK line',marking:'MK line',
 evi:'Visual inspection',externalvisual:'Visual inspection',visualinspection:'Visual inspection',ivcurve:'IV Curve Trace',
 '2dxray':'X-Ray','3dxray':'3D X-Ray',sat:'SAT',sam:'SAM',satsam:'SAT',tscan:'T-scan',cscan:'C-scan',
 dfa:'DFA',decap:'Decap',decapsem:'Decap',plap:'P-Lap',plapsem:'P-Lap',xsection:'X-section',
 xsectionsem:'X-section',fib:'FIB/EDX',fibedx:'FIB/EDX',dielevelvisual:'Die level Visual',dieleveliv:'Die level IV'
};
const dfaColumns=['Decap','P-Lap','X-section','FIB/EDX','Die level Visual','Die level IV'];
const summaryKey=value=>{
 const key=labelKey(value),bin=/^(?:bin|b)(\d+)(rate)?$/.exec(key);
 return bin ? (bin[2]?'rate:':'bin:')+'B'+Number(bin[1]) : summaryColumn[key];
};
const unitKey=value=>unitColumn[labelKey(value)];
const lotText=value=>value.trim().replace(/\s*([._-])\s*/g,'$1');
const lotId=value=>/^[A-Z0-9]+(?:[._ -][A-Z0-9]+)*$/i.test(value)&&/\d/.test(value)&&value.length>=5;
const lotKey=value=>lotText(value).replace(/\s+/g,'').toUpperCase();
const serialCode=value=>/^(?:UNIT\s*#?\s*)?([A-Z]*\d+[A-Z]*)$/i.exec(value?.trim())?.[1];
const numeric=value=>/^[-+]?\d+(?:\.\d+)?$/.test(String(value??'').replace(/,/g,'').trim())
 ? Number(String(value).replace(/,/g,'')) : '';
const percentage=value=>typeof value==='string'&&/%$/.test(value)&&numeric(value.slice(0,-1))!==''?numeric(value.slice(0,-1))/100:'';

function gridLines(operators,{OPS,Util}){
 const horizontal=[],vertical=[],stack=[];
 let matrix=[1,0,0,1,0,0];
 for(const [index,operation] of operators.fnArray.entries()){
  const args=operators.argsArray[index];
  if(operation===OPS.save)stack.push(matrix);
  else if(operation===OPS.restore)matrix=stack.pop()||matrix;
  else if(operation===OPS.transform)matrix=Util.transform(matrix,args);
  else if(operation===OPS.constructPath&&args?.[2]&&[OPS.stroke,OPS.closeStroke,OPS.fill,OPS.eoFill].includes(args[0])){
   const [x1,y1,x2,y2]=args[2],point=(x,y)=>[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]];
   const corners=[point(x1,y1),point(x1,y2),point(x2,y1),point(x2,y2)];
   const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1]);
   const left=Math.min(...xs),right=Math.max(...xs),bottom=Math.min(...ys),top=Math.max(...ys);
   if(right-left>=16&&top-bottom<=1.5)horizontal.push({at:(bottom+top)/2,from:left,to:right});
   if(top-bottom>=12&&right-left<=1.5)vertical.push({at:(left+right)/2,from:bottom,to:top});
  }
 }
 return {horizontal,vertical};
}

const crossing=(lines,position)=>[...new Set(lines.filter(line=>line.from-1<=position&&line.to+1>=position)
 .map(line=>Math.round(line.at)))].sort((a,b)=>a-b);
const bounds=(edges,value)=>[edges.findLast(edge=>edge<value),edges.find(edge=>edge>value)];
const hasBounds=limits=>limits.every(Number.isFinite);
const partsIn=(lines,[left,right],[bottom,top])=>lines.filter(line=>line.y>bottom&&line.y<top)
 .flatMap(line=>line.parts.filter(part=>center(part)>left&&center(part)<right).map(part=>part.text));
const cleanCell=value=>value.replace(/\s+([-_])\s+(?=\w)/g,'$1').trim();
const isResult=value=>value&&!/^(?:[-–—]+|n\/?a)$/i.test(value);

function backgroundCells(pages){
 const fields={};
 for(const page of pages){
  if(!page.grid)continue;
  const {horizontal,vertical}=page.grid;
  for(const line of page){
   for(const part of line.parts||[]){
    const field=aliases.get(labelKey(part.text));
    if(!field)continue;
    const edges=crossing(vertical,line.y);
    const [left,right]=bounds(edges,center(part)),end=edges.find(edge=>edge>right);
    const span=bounds(crossing(horizontal,center(part)),line.y);
    if(![left,right,end].every(Number.isFinite)||!hasBounds(span))continue;
    const value=partsIn(page,[right,end],span).join(field==='lots'?'\n':' ');
    if(isResult(value))fields[field]||=value;
   }
  }
 }
 return fields;
}

function resultRow(number,lot,values){
 const {failMode='',failPin='',...columns}=values;
 const raw=Object.fromEntries(Object.entries(columns).filter(([,value])=>isResult(value)).map(([name,value])=>[name,cleanCell(value)]));
 return {id:JSON.stringify([lot,number]),sourceUnit:'UNIT#'+number,lot,failPin,failMode,results:globalThis.FACore.unitResults({results:raw})};
}

function gridUnitTable(lines,header,knownLots){
 if(!lines.grid)return null;
 const {horizontal,vertical}=lines.grid,x=center(header.part);
 const borders=crossing(horizontal,x),[headerBottom,headerTop]=bounds(borders,header.line.y);
 if(!hasBounds([headerBottom,headerTop]))return null;
 const rowLines=lines.filter(line=>line.y<headerBottom);
 const serials=rowLines.flatMap(line=>{
  const limits=bounds(crossing(vertical,line.y),x);
  if(!hasBounds(limits))return [];
  const number=serialCode(partsIn([line],limits,[-Infinity,Infinity]).join(' '));
  const band=bounds(borders,line.y);
  return number&&hasBounds(band)?[{line,number,band}]:[];
 });
 if(!serials.length)return null;
 const columnBorders=crossing(vertical,serials[0].line.y);
 const phases=new Set();
 const columns=columnBorders.slice(1).flatMap((right,index)=>{
  const left=columnBorders[index],cx=(left+right)/2;
  const splits=crossing(horizontal,cx).filter(y=>y>headerBottom&&y<headerTop);
  const text=partsIn(lines,[left,right],[headerBottom,splits[0]??headerTop]).join(' ');
  const phase=partsIn(lines,[left,right],[splits.at(-1)??headerBottom,headerTop]).join(' ');
  const phaseName=labelKey(phase);
  if(phaseName==='ndfa'||phaseName==='dfa')phases.add(phaseName);
  const key=unitKey(text)||((left>x&&text&&!/^(?:ndfa|dfa)$/i.test(text))?cleanCell(text):'');
  return key?[{key,left,right,cx}]:[];
 });
 if(!columns.some(column=>column.key==='number')||
  !columns.some(column=>!['number','lot','failMode','2DID'].includes(column.key)))return null;
 const units=serials.map(({line,number,band})=>{
  const values={};
  let lot='';
  for(const {key,left,right,cx} of columns){
   if(key==='number')continue;
   const span=bounds(crossing(horizontal,cx),line.y);
   const value=partsIn(rowLines,[left,right],hasBounds(span)?span:band).join(' ');
   if(key==='lot')lot=lotId(lotText(value))?lotText(value):'';
   else if(value)values[key]=[values[key],value].filter(Boolean).join(' / ');
  }
  return resultRow(number,lot||(knownLots.length===1?knownLots[0]:''),values);
 });
 return {units,phases:[...phases]};
}

function columnsFor(parts,keyFor){
 return parts.map(part=>({key:keyFor(part.text),x:center(part)})).filter(column=>column.key);
}
function cellRows(lines,columns){
 return lines.map(({y,parts})=>{
  const values={};
  for(const part of parts){
   const x=center(part);
   const column=columns.reduce((nearest,column)=>Math.abs(x-column.x)<Math.abs(x-nearest.x)?column:nearest);
   values[column.key]=[values[column.key],part.text].filter(Boolean).join(' ');
  }
  return {y,values};
 });
}
function remarkTable(lines){
 const header=lines.findIndex(line=>{
  const columns=columnsFor(line.parts,summaryKey);
  return ['device','lot','input'].every(key=>columns.some(column=>column.key===key));
 });
 if(header<0)return [];
 const columns=columnsFor(lines[header].parts,summaryKey);
 return cellRows(lines.slice(header+1),columns).flatMap(({values:v})=>{
  if(!v.device||!lotId(v.lot||''))return [];
  const bins={},binRates={};
  for(const [key,value] of Object.entries(v)){
   if(key.startsWith('bin:')&&numeric(value)!=='')bins[key.slice(4)]=numeric(value);
   if(key.startsWith('rate:')&&percentage(value)!=='')binRates[key.slice(5)]=percentage(value);
  }
  return [{device:v.device,lot:v.lot,flow:v.flow||'',des:'',retest:'',
   input:numeric(v.input),good:bins.B1??'',fail:numeric(v.fail),yield:percentage(v.yield),bins,binRates,extra:{},reported:true}];
 });
}
function unitTable(lines,knownLots){
 const header=lines.findIndex(line=>line.parts?.some(part=>unitKey(part.text)==='number'));
 if(header<0)return {units:[],phases:[]};
 const headerLine=lines[header],part=headerLine.parts.find(part=>unitKey(part.text)==='number');
 const gridded=gridUnitTable(lines,{line:headerLine,part},knownLots);
 if(gridded)return gridded;
 let columns=columnsFor(lines[header].parts,unitKey);
 const neighboring=lines.slice(Math.max(0,header-2),header+3);
 for(const line of neighboring){
  for(const column of columnsFor(line.parts,unitKey))if(!columns.some(c=>c.key===column.key))columns.push(column);
 }
 if(!columns.some(column=>column.key==='failMode')){
  const parts=neighboring.flatMap(line=>line.parts);
  const fail=parts.find(part=>labelKey(part.text)==='fail');
  const mode=fail&&parts.find(part=>labelKey(part.text)==='mode'&&Math.abs(center(fail)-center(part))<15);
  if(mode)columns.push({key:'failMode',x:(center(fail)+center(mode))/2});
 }
 if(!columns.some(column=>column.key==='failMode'))return {units:[],phases:[]};
 if(columns.some(column=>dfaColumns.includes(column.key)))columns=columns.filter(column=>column.key!=='DFA');
 const headerEnd=neighboring.reduce((last,line)=>{
  const recognized=columnsFor(line.parts,unitKey);
  return recognized.length&&recognized.length===line.parts.length?Math.max(last,lines.indexOf(line)):last;
 },header);
 const data=cellRows(lines.slice(headerEnd+1),columns);
 const rows=data.filter(({values:v})=>serialCode(v.number));
 const resultNames=columns.map(column=>column.key).filter(key=>!['lot','number','failMode','failPin'].includes(key));
 const units=rows.map(({y,values:v},index)=>{
  const lot=lotId(lotText(v.lot||''))?lotText(v.lot):knownLots.length===1?knownLots[0]:'';
  const top=index>0?(rows[index-1].y+y)/2:y+36;
  const bottom=index+1<rows.length?(rows[index+1].y+y)/2:y-36;
  const group=data.filter(line=>line.y<=top&&line.y>bottom);
  const raw=Object.fromEntries(resultNames.map(name=>[name,group.map(line=>line.values[name]).filter(isResult).join(' ')]));
  return resultRow(serialCode(v.number),lot,{...raw,failPin:v.failPin,failMode:v.failMode});
 });
 const phases=neighboring.flatMap(row=>row.parts.map(part=>labelKey(part.text))).filter(label=>['ndfa','dfa'].includes(label));
 return {units,phases};
}
function reportTables(pages){
 const summaries=pages.flatMap(page=>remarkTable(page));
 const lots=summaries.map(row=>row.lot);
 const tables=pages.filter(page=>page.some(line=>summaryHeading.test(line.text||''))||
  page.some(line=>line.parts?.some(part=>unitKey(part.text)==='number')&&line.parts.some(part=>unitKey(part.text)==='lot')))
  .map(page=>unitTable(page,lots)).filter(table=>table.units.length);
 return {summaries,units:tables.flatMap(table=>table.units),phases:tables.flatMap(table=>table.phases)};
}

export function reportRequest(report,name,id) {
 const values={},narrative=[],history=[];
 let metadata=false;
 for(const line of (report.background||'').split('\n')){
  if(/^\s*\[p\. \d+\]$|^\s*Failure History\s*$/i.test(line))continue;
  const cells=line.split(/\s*\|\s*/).map(cell=>cell.trim());
  const isTable=cells.some(cell=>/^(?:jobname|qty_in|ft yield)$/i.test(cell));
  if(isTable)break;
  let found=false;
  for(let i=0;i<cells.length;i++){
   const [label,...inline]=cells[i].split(/[:：]/);
   const field=aliases.get(labelKey(label));
   if(!field||field==='history')continue;
   metadata=true;
   const next=cells[i+1]||'';
   const value=(inline.join(':').trim()||(!aliases.has(labelKey(next))?next:'')).trim();
   if(!value||/^[-–—]+$/.test(value))continue;
   values[field] ||= value;
   found=true;
  }
  if(!metadata){
   const detail=cells.filter(cell=>labelKey(cell)!=='failurehistory').join(' ').trim();
   if(detail)history.push(detail);
  }
  if(!found&&cells.length===1&&line.trim())narrative.push(line.trim());
 }
 const list=value=>[...new Set((value||'').split(/[,;，；、\n]+/).map(part=>part.trim()).filter(Boolean))];
 Object.assign(values,report.labels);
 const {summaries:reported=[],units:parsedUnits=[],phases=[]}=report.tables||{};
 const backgroundLots=list(values.lots?.replace(/\s*[/|+]\s*/g,',')).map(lotText).filter(lotId);
 const tableLots=reported.map(row=>row.lot).filter(Boolean);
 const lotCandidates=[...backgroundLots,...tableLots,...parsedUnits.map(row=>row.lot)];
 const lots=[...new Map(lotCandidates
  .filter(Boolean).map(lot=>[lotKey(lot),lot])).values()];
 const deviceText=value=>value.replace(/\s*-\s*/g,'-');
 const devices=[...new Set((reported.some(row=>row.device)?reported.map(row=>row.device):list(values.device)).filter(Boolean).map(deviceText))];
 const summaries=[...reported,...lots.filter(lot=>!tableLots.some(value=>lotKey(value)===lotKey(lot))).map(lot=>({
  lot,device:devices.length===1?devices[0]:'',flow:'',des:'',retest:'',input:'',good:'',fail:'',yield:'',
  bins:{},binRates:{},extra:{},reported:true
 }))];
 const units=parsedUnits.map(unit=>({...unit,lot:unit.lot||(lots.length===1?lots[0]:'')}));
 const customer=values.customer||'';
 const rawRequester=values.requester||'';
 const [,requester,department]=/^(.*?)\s*\(([^()]+)\)\s*$/.exec(rawRequester)||['',...rawRequester.split(/\s*\/\s*/,2)];
 const date=reportDate(report.date||'')||reportDate(values.date||'');
 const analysis=values.analysis||narrative.map(line=>line.replace(/^\d+[.)]\s*/,'')).find(line=>/^(?:NDFA|DFA|NDFA\s*\/\s*DFA)$/i.test(line))||
  ['ndfa','dfa'].filter(phase=>phases.includes(phase)).join(' / ');
 const warnings=[];
 if(!date||!devices.length||!lots.length)warnings.push('PDF 기본 정보 확인 필요 · '+[!date&&'요청일',!devices.length&&'Device',!lots.length&&'Lot'].filter(Boolean).join(' / '));
 if(!units.length||units.some(unit=>!unit.lot))warnings.push(!units.length?'FA Summary에서 Unit 표를 읽지 못했습니다.':'FA Summary에서 일부 Unit의 Lot을 확인하지 못했습니다.');
 return {
  schema:1,sourceFile:name,pdfOrigin:id,customer:/^SANDISK$/i.test(customer)?'SAN':customer,
  devices,lots,date,reportDate:date,
  sampleQtyText:values.qty||'',mode:/^(?:NDFA|DFA|NDFA\s*\/\s*DFA)$/i.test(analysis)?analysis.toUpperCase():'',
  status:'Requested',fields:{background:values.history||history.join('\n')||narrative.join('\n'),
   requester:requester||'',department:values.department||department||'',sampleDate:date,failMode:values.mode||'',failRate:values.rate||'',pinInformation:'Refer to right table'},
  summaries,units,warnings,sourceCells:{}
 };
}

export function checkPdf(bytes) {
 if(!new TextDecoder().decode(bytes.slice(0,8)).startsWith('%PDF-'))throw Error('PDF 파일을 선택해 주세요.');
}

export async function openPdfDocument(bytes) {
 const pdfjs = await import(pdfBase+'legacy/build/pdf.min.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc = pdfBase+'legacy/build/pdf.worker.min.mjs';
 return pdfjs.getDocument({
  data:new Uint8Array(bytes).slice(),isEvalSupported:false,standardFontDataUrl:pdfBase+'standard_fonts/',
  cMapUrl:pdfBase+'cmaps/'
 });
}

export async function readReport(bytes) {
 const pdfjs=await import(pdfBase+'legacy/build/pdf.min.mjs');
 const task=await openPdfDocument(bytes);
 try{
  const pdf=await task.promise, pages=[];
  for(let number=1;number<=pdf.numPages;number++){
   const page=await pdf.getPage(number);
   const lines=pageLines((await page.getTextContent()).items);
   if(isBackgroundPage(lines)||lines.some(line=>summaryHeading.test(line.text)||
    line.parts.some(part=>unitKey(part.text)==='number')&&line.parts.some(part=>unitKey(part.text)==='lot'))){
    try{lines.grid=gridLines(await page.getOperatorList(),pdfjs);}
    catch(error){console.warn('FA table lines unavailable',error);}
   }
   pages.push(lines);
  }
  return extractReport(pages);
 }finally{await task.destroy();}
}

let connection;
function db() {
 if(!connection)connection=new Promise((resolve,reject)=>{
  const request=indexedDB.open('QAFAReports',1);
  request.onupgradeneeded=()=>{
   request.result.createObjectStore('reports',{keyPath:['requestId','id']}).createIndex('request','requestId');
   request.result.createObjectStore('files');
  };
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 }).catch(error=>{connection=null;throw error;});
 return connection;
}
async function transaction(stores,mode,run) {
 const database=await db();
 return new Promise((resolve,reject)=>{
  const tx=database.transaction(stores,mode);
  const result=run(tx);
  tx.oncomplete=()=>resolve(result?.result);
  tx.onabort=()=>reject(tx.error||Error('FA Report 저장소 작업이 중단됐습니다.'));
 });
}
export function reportList(requestId) {
 return transaction('reports','readonly',tx=>tx.objectStore('reports').index('request').getAll(requestId));
}
export async function reportsForRequest(requestId,aliases=[]) {
 const lists=await Promise.all([requestId,...aliases].map(reportList));
 const reports=new Map();
 for(const report of lists.flat()){
  const previous=reports.get(report.id);
  if(!previous||report.savedAt>previous.savedAt)reports.set(report.id,report);
 }
 return [...reports.values()].sort((a,b)=>reportDate(b.date||'').localeCompare(reportDate(a.date||''))||b.savedAt.localeCompare(a.savedAt));
}
export function reportFile(id) {
 return transaction('files','readonly',tx=>tx.objectStore('files').get(id));
}
export function clearReports() {
 return transaction(['reports','files'],'readwrite',tx=>{
  tx.objectStore('reports').clear();
  tx.objectStore('files').clear();
 });
}
export function saveReport(report,file) {
 return transaction(['reports','files'],'readwrite',tx=>{
  tx.objectStore('files').put(file,report.id);
  tx.objectStore('reports').put(report);
 });
}
