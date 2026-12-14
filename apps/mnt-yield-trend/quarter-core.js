import {stageFlows} from './core.js?v=102';

const text = value => String(value ?? '').trim();
const key = value => text(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
const number = value => text(value) === '' ? null : Number(text(value).replaceAll(',', ''));

export function quarterPeriod(value) {
 const raw = text(value).toUpperCase().replace(/\s+/g, '');
 const explicit = raw.match(/^(20\d{2})Y?[-/]?(?:Q([1-4])|([1-4])Q)$/);
 if (explicit) return explicit[1] + ' Q' + (explicit[2] || explicit[3]);
 if (/^20\d{2}Y?$/.test(raw)) return raw.slice(0, 4) + 'Y';
 const dated = raw.match(/^(20\d{2})[-/](1[0-2]|0?[1-9])(?:$|[-/])/)
  || raw.match(/^(20\d{2})(0[1-9]|1[0-2])(?:$|\d{2})/);
 const excelDate = raw.match(/^(1[0-2]|0?[1-9])\/\d{1,2}\/(20\d{2}|\d{2})$/);
 if (dated) return dated[1] + ' Q' + Math.ceil(Number(dated[2]) / 3);
 return excelDate ? excelDate[2].padStart(4,'0').replace(/^00/,'20') + ' Q' + Math.ceil(Number(excelDate[1]) / 3) : '';
}

export function parseQuarterWorkbook(workbook, xlsx) {
 const yields = new Map(), defects = new Map();
 for (const sheet of workbook.SheetNames) {
  const rows = xlsx.utils.sheet_to_json(workbook.Sheets[sheet], {header:1, defval:'', raw:false});
  let columns, periodValue, matrix;
  for (const row of rows) {
   const headers = row.map(key);
   const col = (...names) => headers.findIndex(value => names.includes(value));
   const period = col('QUARTER','PERIOD','MONTH','DATE','NOTEDATE','ASSYOUTTIME','S31OUTTIME');
   const input = col('ASSYINQTY','SUMASSYINQTY','INQTY');
   const output = col('ASSYOUTQTY','SUMASSYOUTQTY','OUTQTY');
   const mode = col('DEFECTMODE','DEFECTNAME','FAILMODE','DEFECT');
   const defect = col('DEFECTQTY','FAILQTY','DEFECTCOUNT');
   const ppm = col('PPM','DPPM','DEFECTPPM');
   const periods = mode < 0 ? [] : row.flatMap((value,index)=>/Q|^20\d{2}Y?$/i.test(text(value)) && quarterPeriod(value) ? [{period:quarterPeriod(value),index}] : []);
   if (mode >= 0 && periods.length) {
    matrix = {mode,periods};
    columns = null;
    continue;
   }
   if (period >= 0 && ((mode < 0 && input >= 0 && output >= 0) || (mode >= 0 && (defect >= 0 || ppm >= 0)))) {
    columns = {period,input,output,mode,defect,ppm,device:col('DEVICE','CUSTDEVICE','PARTNO'),lot:col('LOT','LOTNO','LOTID')};
    matrix = null;
    periodValue = '';
    continue;
   }
   if (matrix) {
    const label = text(row[matrix.mode]);
    if (!label || /^(?:SUB\s*)?(?:GRAND\s*)?TOTAL\b/i.test(label)) continue;
    for (const {period,index} of matrix.periods) {
     const rate = number(row[index]);
     if (Number.isFinite(rate) && rate >= 0) defects.set(JSON.stringify([period,label.toUpperCase()]), {period,device:'',mode:label,ppm:rate,input:null,periodValue:period});
    }
    continue;
   }
   if (!columns) continue;
   if (text(row[columns.period])) periodValue = text(row[columns.period]);
   const periodKey = quarterPeriod(periodValue);
   const device = text(row[columns.device]), lot = text(row[columns.lot]);
   if (!periodKey || /^(?:SUB\s*)?(?:GRAND\s*)?TOTAL\b/i.test(device)) continue;
   const inQty = number(row[columns.input]), outQty = number(row[columns.output]);
   const scope = [periodValue,device.toUpperCase(),lot.toUpperCase()];
   if (columns.mode < 0 && inQty > 0 && Number.isFinite(outQty) && outQty >= 0 && outQty <= inQty) {
    yields.set(JSON.stringify(scope), {period:periodKey,device,input:inQty,output:outQty});
   }
   if (columns.mode < 0) continue;
   const label = text(row[columns.mode]), qty = number(row[columns.defect]), rate = number(row[columns.ppm]);
   if (!label || /^(?:SUB\s*)?(?:GRAND\s*)?TOTAL\b/i.test(label)) continue;
   const countRate = inQty > 0 && Number.isFinite(qty) && qty >= 0 ? qty / inQty * 1e6 : null;
   const value = countRate ?? (Number.isFinite(rate) && rate >= 0 ? rate : null);
   if (value != null) defects.set(JSON.stringify([...scope,label.toUpperCase()]), {period:periodKey,device,mode:label,ppm:value,input:inQty > 0 ? inQty : null,periodValue});
  }
 }
 if (!yields.size && !defects.size) throw Error('날짜·월·분기와 Assy 수량 또는 Defect Mode PPM 열을 확인하세요.');
 return {yields:[...yields.values()],defects:[...defects.values()]};
}

export function quarterlyYield(lots, imported, matches) {
 const source = imported.length ? imported : lots.map(row => {
  const [input,output] = stageFlows(row).assy;
  return {...row,period:quarterPeriod(row.date),input,output};
 });
 const periods = new Map();
 for (const row of source) {
  if (!row.period || !matches(row) || !(row.input > 0) || !Number.isFinite(row.output) || row.output < 0 || row.output > row.input) continue;
  if (!periods.has(row.period)) periods.set(row.period,{period:row.period,input:0,output:0,files:new Set()});
  const total = periods.get(row.period);
  total.input += row.input;
  total.output += row.output;
  if (row.file) total.files.add(row.file);
 }
 return [...periods.values()].sort((a,b) => a.period.localeCompare(b.period)).map(row => ({...row,yield:row.output / row.input * 100}));
}

export function quarterlyDefects(rows, matches) {
 const groups = new Map();
 for (const row of rows.filter(matches)) {
  const id = JSON.stringify([row.period,row.mode.toUpperCase()]);
  if (!groups.has(id)) groups.set(id, []);
  groups.get(id).push(row);
 }
 return [...groups.values()].map(items => {
  const {period,mode} = items[0];
  const allWeighted = items.every(row => row.input > 0);
  const standalone = items.length === 1 && /Q|^20\d{2}Y?$/i.test(items[0].periodValue);
  const ppm = allWeighted ? items.reduce((n,row) => n+row.ppm*row.input,0) / items.reduce((n,row) => n+row.input,0)
   : standalone ? items[0].ppm : null;
  return {period,mode,ppm};
 });
}
