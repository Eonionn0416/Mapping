const pdfBase = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/';
const backgroundHeading = /^(?:background|failure\s+history|problem\s+description|问题描述|問題描述|분석\s*배경)(?=\s*[:：]|$)/i;
const summaryHeading = /^(?:fa\s+sum(?:mary)?|failure\s+analysis\s+summary|analysis\s+summary|fa\s*分析|分析总结|분석\s*(?:요약|결과)|conclusions?)(?=\s*[:：]|$)/i;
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
   const separator = !previous ? '' : part.x-previous.end > 12 ? '  |  ' : ' ';
   if(previous&&separator===' '){
    previous.text+=separator+part.text;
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
 const positioned=pages.map((lines,index)=>lines.filter(line=>{
  const text=typeof line==='string'?line:line.text;
  return text.trim()&&text!==String(index+1)&&!/(?:stats\s*chippac|jcet\s*group)\s+confidential/i.test(text);
 }));
 const clean=positioned.map(lines=>lines.map(line=>typeof line==='string'?line:line.text));
 const cover = (clean[0]||[]).join(' ');
 const reportNo = cover.match(/\bFA\s*#\s*([\w-]+(?:\s*\(\s*rev\.?\s*[\w.-]+\s*\))?)/i)?.[1]||'';
 const date = cover.match(/\b(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+20\d{2})\b/i)?.[0]||'';
 return {
  reportNo,date,background:sectionText(clean,backgroundHeading,summaryHeading),
  summary:sectionText(clean,summaryHeading,backgroundHeading),
  ...(positioned[1]?.some(line=>line.parts)?{tables:reportTables(positioned)}:{})
 };
}

const labelKey=value=>value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9가-힣\p{Script=Han}]/gu,'');
const fieldsFor = {
 customer:['customer','customername','고객','客户'],device:['device','deviceno','custlotdevice','고객device'],
 lots:['lot','lotno','lotid','lotnumber','internal lot no','대상lot'],
 qty:['sampleqty','samplequantity','시료수량','样品数量'],
 date:['submitdate','requestdate','farequestdate','요청일자'],
 requester:['requesterdept','requester','요청담당자'],
 origin:['failureorigin','failorigin'],mode:['failmode','failuremode'],rate:['failrate','failurerate'],
 analysis:['analysistype','fatype','분석구분'],condition:['relcondition']
};
const aliases=new Map(Object.entries(fieldsFor).flatMap(([field,labels])=>labels.map(label=>[labelKey(label),field])));
const reportDate=value=>{
 const numeric=value.match(/\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/);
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
 lot:'lot',lotno:'lot',lotid:'lot',sn:'number',failmode:'failMode',failpin:'failPin',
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
const lotId=value=>/^[A-Z0-9]+(?:[. -][A-Z0-9]+)*$/i.test(value)&&/\d/.test(value)&&value.length>=5;
const serialNo=value=>/^[A-Z]*\d+[A-Z]*$/i.test(value);
const numeric=value=>/^[-+]?\d+(?:\.\d+)?$/.test(String(value??'').replace(/,/g,'').trim())
 ? Number(String(value).replace(/,/g,'')) : '';
const percentage=value=>typeof value==='string'&&/%$/.test(value)&&numeric(value.slice(0,-1))!==''?numeric(value.slice(0,-1))/100:'';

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
 const header=lines.findIndex(line=>columnsFor(line.parts,unitKey).some(column=>column.key==='number'));
 if(header<0)return [];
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
 if(!columns.some(column=>column.key==='failMode'))return [];
 if(columns.some(column=>dfaColumns.includes(column.key)))columns=columns.filter(column=>column.key!=='DFA');
 const headerEnd=neighboring.reduce((last,line)=>{
  const recognized=columnsFor(line.parts,unitKey);
  return recognized.length&&recognized.length===line.parts.length?Math.max(last,lines.indexOf(line)):last;
 },header);
 const data=cellRows(lines.slice(headerEnd+1),columns);
 const lotMarkers=data.filter(({values:v})=>lotId(v.lot||''));
 const rows=data.filter(({values:v})=>serialNo(v.number||''));
 const isResult=value=>value&& !/^(?:[-–—]+|n\/?a)$/i.test(value);
 const resultNames=['Visual inspection','X-Ray','3D X-Ray','IV Curve Trace','SAT','SAM','T-scan','C-scan','DFA',...dfaColumns];
 return rows.map(({y,values:v},index)=>{
  const lot=lotMarkers.length?lotMarkers.reduce((nearest,marker)=>Math.abs(y-marker.y)<Math.abs(y-nearest.y)?marker:nearest).values.lot:knownLots.length===1?knownLots[0]:'';
  const top=index>0?(rows[index-1].y+y)/2:y+36;
  const bottom=index+1<rows.length?(rows[index+1].y+y)/2:y-36;
  const group=data.filter(line=>line.y<=top&&line.y>bottom);
  const raw=Object.fromEntries(resultNames.map(name=>[name,group.map(line=>line.values[name]).filter(isResult).join(' ')]));
  raw['3D X-Ray']||=raw['X-Ray'];
  const results=globalThis.FACore.unitResults({results:raw});
  return {id:JSON.stringify([lot,v.number]),sourceUnit:'UNIT#'+v.number,lot,failPin:v.failPin||'',failMode:v.failMode||'',results};
 });
}
function reportTables(pages){
 const summaries=remarkTable(pages[1]||[]);
 const lots=summaries.map(row=>row.lot);
 const units=pages.slice(2).filter(page=>page.some(line=>summaryHeading.test(line.text))).flatMap(page=>unitTable(page,lots));
 return {summaries,units};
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
   if(!field)continue;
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
 const {summaries:reported=[],units=[]}=report.tables||{};
 const backgroundLots=list(values.lots?.replace(/\s*\/\s*/g,',')).filter(lotId);
 const tableLots=reported.map(row=>row.lot).filter(Boolean);
 const lotCandidates=tableLots.length?tableLots:[...backgroundLots,...units.map(row=>row.lot)];
 const lots=[...new Map(lotCandidates
  .filter(Boolean).map(lot=>[lot.replace(/\s+/g,'').toUpperCase(),lot])).values()];
 const deviceText=value=>value.replace(/\s*-\s*/g,'-');
 const devices=[...new Set((reported.some(row=>row.device)?reported.map(row=>row.device):list(values.device)).filter(Boolean).map(deviceText))];
 const summaries=reported.length?reported:lots.map(lot=>({
  lot,device:devices.length===1?devices[0]:'',flow:'',des:'',retest:'',input:'',good:'',fail:'',yield:'',
  bins:{},binRates:{},extra:{},reported:true
 }));
 const customer=values.customer||'';
 const [requester,department]=(values.requester||'').split(/\s*\/\s*/,2);
 const date=reportDate(report.date||'')||reportDate(values.date||'');
 const analysis=values.analysis||narrative.map(line=>line.replace(/^\d+[.)]\s*/,'')).find(line=>/^(?:NDFA|DFA|NDFA\s*\/\s*DFA)$/i.test(line))||'';
 return {
  schema:1,sourceFile:name,pdfOrigin:id,customer:/^SANDISK$/i.test(customer)?'SAN':customer,
  devices,lots,date,reportDate:date,
  sampleQtyText:values.qty||'',mode:/^(?:NDFA|DFA|NDFA\s*\/\s*DFA)$/i.test(analysis)?analysis.toUpperCase():'',
  status:'Requested',fields:{background:history.join('\n')||narrative.join('\n'),
   requester:requester||'',department:department||'',sampleDate:date,failMode:values.mode||'',failRate:values.rate||'',pinInformation:'Refer to right table'},
  summaries,units,warnings:[],sourceCells:{}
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
 const task=await openPdfDocument(bytes);
 try{
  const pdf=await task.promise, pages=[];
  for(let number=1;number<=pdf.numPages;number++){
   const page=await pdf.getPage(number);
   pages.push(pageLines((await page.getTextContent()).items));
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
