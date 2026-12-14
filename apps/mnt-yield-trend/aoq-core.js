const DAY = 86400000;
const text = value => String(value ?? '').trim();
const key = value => text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
const iso = date => date.toISOString().slice(0,10);
const quantity = value => text(value) && /^\d+$/.test(text(value).replaceAll(',','')) ? Number(text(value).replaceAll(',','')) : null;

export function aoqFileDate(name) {
 const stamp = text(name).match(/^Montage AOQ report[_ -]+(\d{8}|\d{6})(?:_[a-f0-9]{12})?\.(?:csv|xlsx?)$/i)?.[1];
 if (!stamp) return '';
 return stamp.length===6 ? '20'+stamp.slice(4)+'-'+stamp.slice(0,2)+'-'+stamp.slice(2,4) : stamp.replace(/^(....)(..)(..)$/, '$1-$2-$3');
}

function workweek(value) {
 const match = text(value).match(/^(\d{1,2})\/(\d{1,2})\s*[~–-]\s*(\d{1,2})\/(\d{1,2})\s*['’]?(\d{2}|\d{4})$/);
 if (!match) return null;
 const [,a,b,c,d,shortYear] = match, year = Number(shortYear)+(shortYear.length===2?2000:0);
 const start = new Date(Date.UTC(year-(Number(a)>Number(c)),Number(a)-1,Number(b)));
 const end = new Date(Date.UTC(year,Number(c)-1,Number(d)));
 return end-start===6*DAY ? {start:iso(start),end:iso(end)} : null;
}

export function parseAOQ(matrix,filename) {
 const reportDate = aoqFileDate(filename);
 if (!reportDate) throw Error('Montage AOQ report 파일명에서 보고일을 찾지 못했습니다.');
 const required = ['INSPECTION','WORKWEEK','PARTNAME','TESTLOT','TOTALQTYTESTED'];
 const header = matrix.findIndex(row=>required.every(name=>row.map(key).includes(name)));
 if (header < 0) throw Error('AOQ CSV의 Inspection / Workweek / Part Name / Testlot # / Total Qty tested 열을 확인하세요.');
 const names = matrix[header].map(key), col = name=>names.indexOf(name);
 const rows = [];
 let inspection='',week;
 for (const row of matrix.slice(header+1)) {
  const at = name=>row[col(name)];
  const period = text(at('WORKWEEK'));
  if (/total/i.test(period)) continue;
  if (text(at('INSPECTION'))) inspection = text(at('INSPECTION'));
  if (period) week = workweek(period);
  const device = text(at('PARTNAME')), lot = text(at('TESTLOT'));
  if (!device || !lot) continue;
  const tested = quantity(at('TOTALQTYTESTED'));
  if (!week || !inspection || tested===null) throw Error('AOQ 상세 행의 주차 / 검사 / 수량을 확인하세요.');
  rows.push({...week,inspection,device,lot,pk:text(at('PKGTYPE')),lead:text(at('PINCOUNT')),
   run:text(at('CUSTOMERRUN')),tested,sample:quantity(at('SAMPLESIZE')),rejected:quantity(at('QTYREJECTEDQA'))});
 }
 if (!rows.length) throw Error('AOQ 상세 Lot이 없습니다.');
 return {reportDate,filename,rows};
}

export function aoqDetails(weekly,reports) {
 const inspections = new Map();
 const ordered = [...reports].sort((a,b)=>a.reportDate.localeCompare(b.reportDate)||String(a.receivedAt||'').localeCompare(String(b.receivedAt||''))||a.filename.localeCompare(b.filename));
 for (const report of ordered) {
  const groups = new Map();
  for (const row of report.rows) {
   const id = JSON.stringify([row.start,row.inspection]);
   if (!groups.has(id)) groups.set(id,new Map());
   groups.get(id).set(JSON.stringify(row),{...row,series:row.inspection,qty:row.tested});
  }
  for (const [id,rows] of groups) inspections.set(id,[...rows.values()]);
 }
 const production = weekly.flatMap(row=>{
  const actual = Number.isFinite(row.qty?.assy) && row.qty.assy>=0;
  const qty = actual ? row.qty.assy : row.qty?.evi;
  if (!Number.isFinite(qty) || qty<0 || !row.date) return [];
  const date = new Date(row.date+'T00:00:00Z');
  if (!Number.isFinite(+date)) return [];
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
  return [{...row,start:iso(date),end:iso(new Date(+date+6*DAY)),series:actual?'Assembly Out Qty':'EVI Out Qty (Weekly)',qty}];
 });
 return production.concat(...inspections.values()).sort((a,b)=>a.start.localeCompare(b.start)||a.series.localeCompare(b.series)||a.lot.localeCompare(b.lot));
}
