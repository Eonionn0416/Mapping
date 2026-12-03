const text=v=>String(v??'').trim();
export const number=v=>typeof v==='number'&&Number.isFinite(v)?v:/^-?\d+(?:\.\d+)?$/.test(text(v))?Number(v):null;
export function stamp(value,XLSX){
 if(value==null||value==='')return '';
 if(typeof value==='number'){
  const d=XLSX.SSF.parse_date_code(value);if(!d)return '';
  return `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}T${String(d.H).padStart(2,'0')}:${String(d.M).padStart(2,'0')}:${String(Math.min(59,Math.round(d.S))).padStart(2,'0')}`;
 }
 return text(value).replace(/\//g,'-').replace(' ','T');
}
const numbers=value=>text(value).split(/[\r\n/]+/).map(number).filter(v=>v!==null);
export function parseNBM(bytes,name,XLSX){
 const book=XLSX.read(bytes,{type:'array',raw:true,cellDates:false,cellStyles:true,bookFiles:true});
 const sheet=book.Sheets['NBM Report'];if(!sheet)throw Error('NBM Report 시트가 없습니다.');
 const a=XLSX.utils.sheet_to_json(sheet,{header:1,defval:null,blankrows:true});
 const header=a.findIndex(r=>text(r[1])==='WO#');if(header<0)throw Error('WO# 헤더가 없습니다.');
 const ctqStart=a.findIndex(r=>text(r[0])==='CTQ items');
 const xmlFile=book.files?.['xl/worksheets/sheet'+(book.SheetNames.indexOf('NBM Report')+1)+'.xml'];
 const xml=xmlFile?new TextDecoder().decode(xmlFile.content):'';
 const styles=new Map();
 for(const match of xml.matchAll(/<c\b([^>]*)>/g)){
  const address=match[1].match(/\br="([^"]+)"/)?.[1],style=Number(match[1].match(/\bs="(\d+)"/)?.[1]||0);
  if(address)styles.set(address,style);
 }
 const colorAt=address=>book.Styles?.Fonts?.[book.Styles?.CellXf?.[styles.get(address)||0]?.fontId]?.color?.rgb||'';
 const specSheet=book.Sheets.Spec_Windowtime;
 const windowSpecs=specSheet?XLSX.utils.sheet_to_json(specSheet,{header:1,defval:null}).slice(2).map(r=>r.map(text)):[];
 const lots=[];
 for(let c=2;c<a[header].length;c+=7){
  const wo=text(a[header][c]);if(!wo)continue;
  const processes=[],ctq=[];let totalYield=null,defects=[];
  for(let i=header+2;i<(ctqStart<0?a.length:ctqStart);i++){
   const r=a[i],label=text(r[0]),process=text(r[1]);if(!label)continue;
   if(label==='Total Assy Yield'){const value=number(r[c+6]);totalYield=value===null?null:value*100;continue;}
   if(label==='Assy top Three Defect Mode/Rate'){
    for(const line of text(r[c+6]).split(/[\r\n]+/)){
     const m=line.match(/^\s*\d+\.\s*(.+?)\s*:\s*([\d.]+)\s*%/);if(m)defects.push({name:m[1].trim(),dppm:Number(m[2])*10000});
    }continue;
   }
   if(!process||process==='All')continue;
   const start=stamp(r[c],XLSX),end=stamp(r[c+1],XLSX),input=number(r[c+4]),output=number(r[c+5]);
   const elapsed=start&&end?(Date.parse(end+'Z')-Date.parse(start+'Z'))/3600000:null;
   processes.push({process,label,start,end,input,output,yield:input>0&&output!==null?100*output/input:null,
    reportedYield:number(r[c+6]),mlt:elapsed!==null&&elapsed>=0?elapsed:null,reportedMlt:number(r[c+2]),windows:numbers(r[c+3]),windowRaw:text(r[c+3])});
  }
  for(let i=ctqStart+1;ctqStart>=0&&i<a.length;i++){
   const r=a[i];if(!text(r[0]))continue;
   const process=text(r[1]),color=colorAt(XLSX.utils.encode_cell({r:i,c:c+1}));
   ctq.push({item:text(r[0]),process,spec:text(r[c]),actualRaw:text(r[c+1]),values:numbers(r[c+1]),color,kind:colorKind(color),out:processes.find(p=>p.process===process)?.end||''});
  }
  const db=processes.find(p=>p.process==='D/B');
  lots.push({wo,dbIn:db?.start||'',input:db?.input??null,totalYield,defects,processes,ctq});
 }
 const dateMatch=name.match(/_(\d{2})(\d{2})(\d{2})(?:_|\.)/);
 if(!dateMatch)throw Error('NBM 보고일을 파일명에서 찾을 수 없습니다.');
 if(!lots.length)throw Error('NBM WO 데이터가 없습니다.');
 return {kind:'nbm',schema:1,date:`20${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`,name,lots,windowSpecs};
}
export function latestLots(reports){
 const lots=new Map();
 for(const report of [...reports].filter(r=>r.kind==='nbm').sort((a,b)=>a.date.localeCompare(b.date)))
  for(const lot of report.lots)lots.set(lot.wo,{...lot,reportDate:report.date,source:report.name});
 return [...lots.values()];
}
export function lotAliases(value){
 const lot=String(value??'').trim().toUpperCase();
 return [...new Set([lot,.../^U\d+$/.test(lot)?[lot.slice(1)]:/^\d+$/.test(lot)?['U'+lot]:[]])].filter(Boolean);
}
export function nbmYieldRecords(reports){
 const records=[];
 for(const lot of latestLots(reports)){
  const test=lot.processes.find(p=>p.process==='F/T');
  const modes={};for(const d of lot.defects)modes[d.name]=(modes[d.name]||0)+d.dppm*(lot.input||0)/1e6;
  for(const customer of ['SAN','SAN2'])for(const metric of ['Assy','FT']){
   const isTest=metric==='FT',input=isTest?test?.input:lot.input,yieldValue=isTest?test?.yield:lot.totalYield;
   if(!Number.isFinite(yieldValue)||!(input>0))continue;
   const reject=isTest?Math.max(0,input-test.output):input*(1-yieldValue/100);
   records.push({customer,metric,lot:lot.wo,aliases:lotAliases(lot.wo),device:lot.device||'',date:lot.reportDate,time:lot.reportDate,
    source:lot.source,dateBasis:'NBM 보고일',input,output:isTest?test.output:null,yield:yieldValue,reject,
    defects:isTest?{'Test Reject (전체 · 모드 미제공)':reject}:modes,
    defectNote:isTest?'Test In − Out 전체 Reject':'보고서 Top 3 비율 기반 · 전체 불량 모드 목록은 아님',
    id:JSON.stringify(['Sandisk NBM',metric,lot.wo,lot.reportDate])});
  }
 }
 return records;
}
export function dailyYield(lots){
 const days=new Map();
 for(const lot of lots){if(!lot.dbIn||!(lot.input>0)||lot.totalYield===null)continue;
  const day=lot.dbIn.slice(0,10);if(!days.has(day))days.set(day,{day,input:0,good:0,defects:new Map()});
  const d=days.get(day);d.input+=lot.input;d.good+=lot.input*lot.totalYield/100;
  for(const defect of lot.defects)d.defects.set(defect.name,(d.defects.get(defect.name)||0)+defect.dppm*lot.input);
 }
 return [...days.values()].sort((a,b)=>a.day.localeCompare(b.day)).map(d=>({...d,yield:100*d.good/d.input}));
}
export function specBounds(spec){
 const value=text(spec).replace(/,/g,'').replace(/−/g,'-');
 let m=value.match(/(-?\d+(?:\.\d+)?)\s*(?:\+\/-|±)\s*(\d+(?:\.\d+)?)/);
 if(m)return {low:Number(m[1])-Number(m[2]),high:Number(m[1])+Number(m[2])};
 m=value.match(/(-?\d+(?:\.\d+)?)\s*[~～]\s*(-?\d+(?:\.\d+)?)/);
 if(m)return {low:Number(m[1]),high:Number(m[2])};
 m=value.match(/(?:Max\.?\s*|<=\s*|≤\s*|<\s*)(-?\d+(?:\.\d+)?)/i);if(m)return {low:null,high:Number(m[1]),strictHigh:/^\s*</.test(value)&&!/^\s*<=/.test(value)};
 m=value.match(/(?:Min\.?\s*|>=\s*|≥\s*|>\s*)(-?\d+(?:\.\d+)?)/i);if(m)return {low:Number(m[1]),high:null,strictLow:/^\s*>/.test(value)&&!/^\s*>=/.test(value)};
 return null;
}
export function colorKind(color){
 const rgb=String(color).slice(-6);if(!/^[a-f\d]{6}$/i.test(rgb))return '미분류';
 const r=parseInt(rgb.slice(0,2),16),g=parseInt(rgb.slice(2,4),16),b=parseInt(rgb.slice(4),16);
 if(b>r*1.3&&b>g*1.2)return 'CPK';
 if(g>r*1.2&&g>b*1.2)return 'AVG';
 return '미분류';
}
