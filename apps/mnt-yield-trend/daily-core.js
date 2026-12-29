export const dailyType = 'mntDailyYield';
export const sanDailyType = 'sanDailyYield';
export const sanDailyFilename = /^Daily_SAN_Yield_Report_Summary_?\d{10}(?:_[a-f0-9]{12})?\.xlsx$/i;
export const dailyCollection = 'mntYieldRecords';
export const dailyFilename = /^Daily_MNT_Yield_Report_Summary_?\d{10}(?:_[a-f0-9]{12})?\.xlsx$/i;
export const lotKey = value => String(value ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
const fieldKey = value => lotKey(value).replace(/[^A-Z0-9]/g, '');
const numeric = value => String(value ?? '').trim() && Number.isFinite(Number(String(value).replace(/,/g,''))) ? Number(String(value).replace(/,/g,'')) : null;
const dateKey = (value, xlsx, date1904) => {
 if (typeof value === 'number') {
  const date = xlsx.SSF.parse_date_code(value,{date1904});
  return date ? [date.y,date.m,date.d].map(part=>String(part).padStart(2,'0')).join('-') : '';
 }
 const source = String(value ?? '').trim();
 const packed = source.match(/^(20\d{2})(\d{2})(\d{2})(?:\d{6})?$/);
 const iso = source.match(/^(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
 const us = source.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|20\d{2})\b/);
 const parts = (packed || iso)?.slice(1) || (us && [us[3].length === 2 ? '20'+us[3] : us[3],us[1],us[2]]);
 if (!parts) return '';
 const date = new Date(Date.UTC(...parts.map((part,index)=>Number(part)-(index===1?1:0))));
 return date.getUTCMonth()+1===Number(parts[1]) && date.getUTCDate()===Number(parts[2]) ? date.toISOString().slice(0,10) : '';
};

export function parseDaily(workbook, xlsx, file) {
 const san = sanDailyFilename.test(file);
 const reportType = san ? sanDailyType : dailyType;
 const lots = new Map(), date1904 = !!workbook.Workbook?.WBProps?.date1904;
 let found = false;
 for (const name of workbook.SheetNames) {
  const matrix = xlsx.utils.sheet_to_json(workbook.Sheets[name],{header:1,defval:'',raw:true});
  const header = matrix.findIndex(row=>['CUSTDEVICE','SUBLOT','ISSUEQTY','EVIOUTQTY','S31OUTTIME'].every(key=>row.some(value=>fieldKey(value)===key)));
  if (header < 0) {
   if (san && /^Daily SAN Yield Report Summary$/i.test(name.trim()) &&
       !matrix.some(row=>row.some(value=>String(value??'').trim()))) found = true;
   continue;
  }
  found = true;
  const fields = new Map(matrix[header].map((value,index)=>[fieldKey(value),index]));
  for (const row of matrix.slice(header+1)) {
   const get = key => row[fields.get(key)];
   const device = lotKey(get('CUSTDEVICE')), lot = lotKey(get('SUBLOT'));
   if (!device || !lot || /TOTAL/.test(lot) || /TOTAL/.test(device)) continue;
   const inputDate = dateKey(get('ISSUETIME'),xlsx,date1904);
   const outputDate = dateKey(get('S31OUTTIME'),xlsx,date1904);
   if (!inputDate && !outputDate) continue;
   const reportStamp = file.match(/\d{10}/)?.[0] || '';
   const id = JSON.stringify([reportType,file,device,lot]);
   if (!lots.has(id)) {
    const input = numeric(get('ISSUEQTY')), output = outputDate ? numeric(get('EVIOUTQTY')) : null;
    const assy = output >= 0 && output !== null && input > 0 ? output/input*100 : null;
    lots.set(id,{id,reportType,file,reportStamp,device,lot,
     run:lotKey(get('RUNNO')),pk:lotKey(get('PKGID')),lead:lotKey(get('LEADID')),
     schedule:lotKey(get('SCHDTYPE')),inputDate,outputDate,date:outputDate||inputDate,input,output,
     rates:{assy},qty:{assy:output},defects:{},reportedDefects:false});
   }
   const mode = String(get('REJMODE') ?? '').trim(), count = numeric(get('REJQTY'));
   if (count >= 0 && count !== null) {
    const record = lots.get(id);
    record.reportedDefects = true;
    if (mode && count > 0) {
     const key = lotKey(mode);
     record.defects[key] = (Object.hasOwn(record.defects,key)?record.defects[key]:0)+count;
    }
   }
  }
 }
 if (!found) throw Error((san?'SAN':'MNT')+' Daily Yield 보고서의 CUST DEVICE / SUB LOT / S31 OUT TIME 열을 찾지 못했습니다.');
 return [...lots.values()];
}

export const defectQty = row => Object.values(row.defects).reduce((sum,count)=>sum+count,0);
export const dailyPpm = row => row.input > 0 && row.reportedDefects ? defectQty(row)/row.input*1e6 : null;
export function mergeDaily(...lists) {
 const lots = new Map();
 for (const row of lists.flat()) {
  const key = JSON.stringify([row.device,row.lot]);
  const previous = lots.get(key);
  const completed = row.rates.assy != null;
  const previousCompleted = previous?.rates.assy != null;
  if (!previous || (completed===previousCompleted
    ? (row.reportStamp+' '+row.file) >= (previous.reportStamp+' '+previous.file)
    : completed)) lots.set(key,row);
 }
 return [...lots.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.lot.localeCompare(b.lot));
}

export function dailyWindow() {
 const today = new Date();
 const start = new Date(today);
 start.setDate(start.getDate()-13);
 return [start,today].map(date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-'));
}
export function dailyLotMatches(rows, query) {
 const key = lotKey(query);
 return key ? rows.filter(row=>[row.lot,row.run].includes(key)) : [];
}

export const quarterOf = date => date.slice(0,4)+' Q'+Math.ceil(Number(date.slice(5,7))/3);
export function rollup(rows, periodOf, from='', to='9999-12-31', dateField) {
 const periods = new Map();
 function period(date) {
  if (!date || date < from || date > to) return null;
  const key = periodOf(date);
  if (!periods.has(key)) periods.set(key,{period:key,input:null,output:null,completedInput:0,completedOutput:0,defectInput:0,defects:{},lots:new Set()});
  return periods.get(key);
 }
 for (const row of rows) {
  const incoming = period(dateField ? row[dateField] : row.inputDate);
  const outgoing = row.outputDate ? (dateField ? incoming : period(row.outputDate)) : null;
  if (incoming && row.input !== null) { incoming.input = (incoming.input??0)+row.input; incoming.lots.add(row); }
  if (!outgoing || row.output === null) continue;
  outgoing.output = (outgoing.output??0)+row.output;
  outgoing.lots.add(row);
  if (row.input > 0) {
   outgoing.completedInput += row.input;
   outgoing.completedOutput += row.output;
   if (row.reportedDefects) {
    outgoing.defectInput += row.input;
    for (const [mode,count] of Object.entries(row.defects)) outgoing.defects[mode] = (Object.hasOwn(outgoing.defects,mode)?outgoing.defects[mode]:0)+count;
   }
  }
 }
 return [...periods.values()].sort((a,b)=>a.period.localeCompare(b.period)).map(row=>({
  ...row,yield:row.completedInput?100*row.completedOutput/row.completedInput:null,
  ppm:row.defectInput?Object.values(row.defects).reduce((sum,count)=>sum+count,0)/row.defectInput*1e6:null
 }));
}
