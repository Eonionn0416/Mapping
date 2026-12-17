export const norm = value => String(value ?? '').trim().toUpperCase().replace(/\s+/g,'');
const key = value => norm(value).replace(/[^A-Z0-9가-힣]/g,'');
export const customer = value => ({AST:'BDR',AUSTIN:'BDR',MSL:'MTK'}[norm(value)] || norm(value));
const find = (fields, names) => Object.entries(fields||{}).find(([label])=>names.includes(key(label)))?.[1];
const quantity = value => {
 const text=String(value??'').replace(/,/g,'').trim();
 return text&&Number.isFinite(Number(text))?Number(text):null;
};
const processOf = value => /^(BUMP(?:ING)?|ASSY|ASSEMBLY)$/i.test(String(value).trim()) ? (/^bum/i.test(value)?'Bump':'Assy') : '';
export const stages = ['Bump CZ/ER/CPI','Bump Qual/PCN','Assy CZ/ER/CPI','Assy Qual/PCN','Assy Pre-MP'];
export function deviceGroup(value, code) {
 const device=norm(value);
 if(code==='MTK'||code==='BDR')return device.slice(0,6);
 if(code==='MNT'||code==='PRD')return device.split('-')[0];
 return device;
}
export function groupSheets(records,code) {
 const sheets=new Map();
 for(const row of records){
  if(!sheets.has(row.sheet))sheets.set(row.sheet,[]);
  sheets.get(row.sheet).push(row);
 }
 const groups=[];
 for(const sheetRows of sheets.values()){
  const keys=new Set(sheetRows.map(row=>deviceGroup(row.device,code)).filter(Boolean));
  // A bump workbook can show the wafer product in Device and the end device in the sheet name.
  const sheetDevice=sheetRows[0].sheet.match(code==='MTK'?/^MT\d{4}(?=[_\s,]|$)/i:code==='BDR'?/^BT\d{2}[A-Z]\d(?=[_\s,]|$)/i:/^$/);
  if(sheetDevice)keys.add(deviceGroup(sheetDevice[0],code));
  const overlapping=groups.filter(group=>[...keys].some(key=>group.keys.has(key)));
  const group={keys,rows:[...sheetRows]};
  for(const previous of overlapping){
   previous.keys.forEach(key=>keys.add(key));
   group.rows.push(...previous.rows);
   groups.splice(groups.indexOf(previous),1);
  }
  groups.push(group);
 }
 return groups.sort((a,b)=>([...a.keys].sort()[0]||a.rows[0].sheet).localeCompare([...b.keys].sort()[0]||b.rows[0].sheet));
}
export function naming(sheet, record) {
 const tokens = sheet.split('_').map(s=>s.trim()).filter(Boolean);
 const processIndex = tokens.findIndex(processOf);
 const stageText = processIndex>=0 ? tokens.slice(processIndex+1).join(' ') : tokens.at(-1)||'';
 const preMp = /^(?:PRE[ -]?MP(?:\d+)?|MP)$/i.test(stageText);
 const prefix = processIndex>=0 ? tokens.slice(0,processIndex) : tokens.slice(0,-1);
 const namedDevice = prefix.length>1 ? prefix.shift() : prefix.length===1&&norm(record.device).startsWith(norm(prefix[0])) ? prefix.shift() : '';
 const process = processIndex>=0 ? processOf(tokens[processIndex]) :
  processOf(find(record.fields,['PROCESS','공정'])||'') || (preMp?'Assy':'');
 const qualified = /\b(?:QUAL(?:IFICATION)?|PCN)\b/i.test(stageText);
 const pilot = /^(?:CZ|ER|CPI|PC[ -]+DOE)(?:\b|\d)/i.test(stageText);
 const stage = process && qualified ? process+' Qual/PCN' : process && pilot ? process+' CZ/ER/CPI' :
  process==='Assy'&&preMp?'Assy Pre-MP':'';
 return {device:String(record.device||namedDevice).trim(),purpose:prefix.join('_')||'',process,stage,stageText};
}
const split = value => String(value??'').split(/[,;\n]+/).map(norm).filter(v=>v&&v!=='-'&&v!=='N/A');
export function normalizeSheets(sheets) {
 return sheets.flatMap(sheet=>{
  const tracking = new Set();
  const matrix=sheet.rows||[];
  for(const [rowIndex,row] of matrix.entries()){
   row.forEach((cell,i)=>{
    const value=String(cell??'');
    const hit=value.match(/(?:DHL|TRACKING(?:\s*(?:NO\.?|#))?|HAWB)\s*[:#]?\s*([\d -]{8,}\d)/i);
    if(hit)tracking.add(hit[1].replace(/\D/g,''));
    if(/^(?:DHL(?:#)?|TRACKING(?:\s*NO\.?)?|HAWB)$/i.test(value.trim())){
     for(const candidate of [row[i+1],matrix[rowIndex+1]?.[i]])if(/^\d{8,20}$/.test(String(candidate??'').trim()))tracking.add(String(candidate).trim());
    }
   });
  }
  return (sheet.records||[]).map(record=>{
   const meta=naming(sheet.purpose,record), fields=record.fields||{};
   const keys=[...new Set([...split(record.lot),...Object.entries(fields).filter(([k])=>
    ['LOTID','LOTNO','SCKLOTNO','WAFER','WAFERLOT','WAFERLOTID','WAFERRUN','RUNNO','CUSTOMERLOT','CUSTLOTNUMBER'].includes(key(k))
   ).flatMap(([,v])=>split(v))])];
   const rowTracking=Object.entries(fields).filter(([k])=>/^(DHL|TRACKING|HAWB)/.test(key(k))).flatMap(([,v])=>String(v).match(/\b\d{8,20}\b/g)||[]);
   const waferQty=quantity(find(fields,['WAFERQTY','WAFERQUANTITY','WFRQTY']));
   const pieceQty=quantity(find(fields,['INQTY','INPUTQTY']))??quantity(find(fields,['QTY','QUANTITY','QTY1','수량1','CHIPQTY','DIEQTY','TOTALICQTY','進量']));
   const qty=pieceQty??waferQty??quantity(record.qty);
   return {...record,...meta,qty,waferQty,customer:customer(sheet.customer),sheet:sheet.purpose,ids:keys,
    unit:pieceQty===null&&waferQty!==null?'Wafer':'Unit',tracking:[...new Set([...rowTracking,...tracking])]};
  });
 });
}
export function families(records) {
 const result=[];
 for(const row of records){
  const model=value=>norm(value).match(/^[A-Z]{2,}\d+[A-Z0-9]*/)?.[0];
  const matching=result.filter(group=>group.customer===row.customer&&norm(row.device)&&group.rows.some(other=>{
   if(!row.ids.some(id=>other.ids.includes(id)))return false;
   if(norm(row.device)===norm(other.device))return true;
   return [row.process,other.process].sort().join('/')==='Assy/Bump' &&
    model(row.device)&&model(row.device)===model(other.device);
  }));
  const group=matching[0]||{customer:row.customer,device:row.device,ids:new Set(),rows:[]};
  if(!matching.length)result.push(group);
  for(const other of matching.slice(1)){
   other.ids.forEach(id=>group.ids.add(id));
   group.rows.push(...other.rows);
   result.splice(result.indexOf(other),1);
  }
  row.ids.forEach(id=>group.ids.add(id));
  group.rows.push(row);
  if(row.process==='Assy')group.device=row.device;
 }
 return result;
}
export function dedicatedRows(workbook,XLSX) {
 return workbook.SheetNames.flatMap(device=>{
  const rows=XLSX.utils.sheet_to_json(workbook.Sheets[device],{header:1,defval:'',raw:false});
  const headers=rows.flatMap((r,i)=>r.some(v=>key(v)==='QUALTOOL')&&r.some(v=>key(v)==='OPERCODE')?[i]:[]);
  return headers.flatMap((header,section)=>{
   const columns=rows[header].map((value,index)=>{
    const label=String(value||'').trim();
    return label&&rows[header].indexOf(value)!==index?label+' ('+(index+1)+')':label;
   });
   const operation=columns.findIndex(v=>key(v)==='OPERCODE');
   return rows.slice(header+1,headers[section+1]??rows.length).filter(r=>r[operation]!==''&&r[operation]!=null).map(r=>({
    device,fields:Object.fromEntries(columns.flatMap((label,i)=>label?[[label,r[i]??'']]:[]))
   }));
  });
 });
}
