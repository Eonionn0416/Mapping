import {matchUnitStrips} from '../../shared/fa-strip-links.js?v=20261228-mtk';
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main',REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const col=n=>{let s='';for(n++;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
export async function buildRequest(record,requestId,bytes,{positions=new Map(),blank=false,reports=[]}={}){
 const zip=await JSZip.loadAsync(bytes),parse=s=>new DOMParser().parseFromString(s,'application/xml'),xml=d=>new XMLSerializer().serializeToString(d),d=parse(await zip.file('xl/worksheets/sheet1.xml').async('string')),data=d.getElementsByTagNameNS(NS,'sheetData')[0];
 if(d.getElementsByTagName('parsererror').length)throw Error('FA 기본 양식 XML 오류');
 const element=n=>d.createElementNS(NS,n),cells=new Map([...data.getElementsByTagNameNS(NS,'c')].map(c=>[c.getAttribute('r'),c])),styles=new Map([...cells].map(([a,c])=>[a,c.getAttribute('s')]));
 function row(n){let r=[...data.children].find(r=>Number(r.getAttribute('r'))===n);if(!r){r=element('row');r.setAttribute('r',n);data.insertBefore(r,[...data.children].find(r=>Number(r.getAttribute('r'))>n)||null);}return r;}
 function put(a,value,style){let c=cells.get(a);if(!c){c=element('c');c.setAttribute('r',a);const r=row(Number(a.match(/\d+/)[0])),number=a=>[...a.match(/^[A-Z]+/)[0]].reduce((v,ch)=>v*26+ch.charCodeAt(0)-64,0);r.insertBefore(c,[...r.children].find(x=>number(x.getAttribute('r'))>number(a))||null);cells.set(a,c);}while(c.firstChild)c.firstChild.remove();c.removeAttribute('t');const saved=styles.get(style||a);if(saved!==undefined&&saved!==null)c.setAttribute('s',saved);if(value===null||value===undefined||value==='')return;if(typeof value==='number'&&Number.isFinite(value)){const v=element('v');v.textContent=value;c.append(v);}else{c.setAttribute('t','inlineStr');const is=element('is'),t=element('t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=String(value);is.append(t);c.append(is);}}
 // Preserve the original form, print settings, drawings and all unrelated package parts.
 for(const a of cells.keys())if([...a.match(/^[A-Z]+/)[0]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)>=13)put(a,'');
 const fields=record.fields||{},serial=date=>date?Math.round((Date.parse(date+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000):'';
 for(const [a,v]of Object.entries({I2:serial(record.date),I3:fields.department,I4:fields.requester,I5:record.sampleQtyText,I6:/^\d{4}-\d{2}-\d{2}$/.test(fields.sampleDate||'')?serial(fields.sampleDate):fields.sampleDate,E9:record.customer,E10:fields.background,E11:fields.relCondition,E12:record.devices.join(', '),E13:record.lots.join(', '),E14:fields.failureOrigin,E15:fields.failMode,E16:fields.pinInformation||(blank?'':'refer to right table'),E17:fields.pcbVendor,E18:fields.shipping,E19:fields.failRate,E26:fields.processIssue,E27:[fields.remark,record.mode].filter(Boolean).join('\n')}))put(a,v);
 function formula(address,expression,cached,style){put(address,'',style);const c=cells.get(address),f=element('f'),v=element('v');f.textContent=expression;if(Number.isFinite(cached))v.textContent=cached;else{c.setAttribute('t','str');v.textContent='';}c.append(f,v);}
 const bins=blank?['B1','B','B']:FACore.bins(record);
 const summaryHeaders=['Device','LOT ID','FLOW','Des','ReTest','InQty','Good','Fail','Yield'];
 const headers=[...summaryHeaders,...bins.flatMap(bin=>[bin,bin==='B1'?'Bin1 rate':bin+' rate'])];
 put('M2','<Lot Summary>','M2');
 headers.forEach((header,i)=>put(col(12+i)+'3',header,i<9?col(12+i)+'3':'V3'));
 bins.forEach((bin,i)=>{
  const address=col(21+i*2)+'3',rate=col(22+i*2)+'3';
  const cached=bin==='B1'?'Bin1 rate':bin+' rate';
  formula(rate,`IF(${address}="","",IF(UPPER(${address})="B1","Bin1 rate",${address}&" rate"))`,undefined,'V3');
  cells.get(rate).getElementsByTagNameNS(NS,'v')[0].textContent=cached;
 });
 const summaries=record.summaries.map(FACore.summaryValues);
 for(let i=0;i<Math.max(4,summaries.length);i++){
  const s=summaries[i]||{}, n=i+4;
  const values=[s.device,s.lot,s.flow,s.des||s.extra?.Des||'',s.retest,s.input,s.good,s.fail,s.yield];
  values.forEach((value,j)=>put(col(12+j)+n,value,col(12+j)+'4'));
  const input=Number(s.input),fail=Number(s.fail);
  const has=s.input!==''&&s.input!=null&&s.fail!==''&&s.fail!=null&&Number.isFinite(input)&&Number.isFinite(fail);
  if(!s.reported){
   formula('S'+n,`IF(COUNT(R${n},T${n})=2,R${n}-T${n},"")`,has?input-fail:undefined,'R4');
   formula('U'+n,`IF(AND(ISNUMBER(R${n}),ISNUMBER(T${n}),R${n}>0),S${n}/R${n},"")`,has&&input>0?(input-fail)/input:undefined,'U4');
  }
  bins.forEach((bin,j)=>{
   const amount=s.bins?.[bin]??'';
   const address=col(21+j*2)+n;
   put(address,amount,'V4');
   if(s.reported)put(col(22+j*2)+n,s.binRates?.[bin]??'','U4');
   else formula(col(22+j*2)+n,`IF(AND(ISNUMBER(${address}),ISNUMBER($R${n}),$R${n}>0),${address}/$R${n},"")`,
    amount!==''&&input>0&&Number.isFinite(Number(amount))?Number(amount)/input:undefined,'U4');
  });
 }
 const units=FACore.orderedUnits(record.units).map(unit=>({...unit,results:FACore.unitResults(unit)}));
 const tests=[...new Set([...FACore.TESTS,...units.flatMap(u=>Object.keys(u.results||{}))])]
  .filter(t=>FACore.key(t)!=='FAILMODE'&&!FACore.unitDetailHeader(t))
  .filter(t=>blank||!(record.pdfOrigin||record.pdfIntakes?.length)||units.some(unit=>Object.hasOwn(unit.results,t)));
 const caption=Math.max(9,record.summaries.length+5),head=caption+1;
 const unitHeaders=['UNIT','Fail Mode','Test name','FAIL PIN',...FACore.UNIT_DETAILS.slice(1),'Strip No','X','Y',...tests];
 put('M'+caption,'<FAIL PIN>','M9');
 unitHeaders.forEach((header,i)=>put(col(12+i)+head,header,i===0?'M10':'N10'));
 const matched=matchUnitStrips(units,positions);
 units.forEach((u,i)=>{
  const coords=matched[i]||u.manualPosition||u.stripPosition;
  const [testName,...details]=FACore.UNIT_DETAILS.map(header=>FACore.unitDetail(u,header));
  const values=['UNIT#'+u.number,u.failMode||u.results?.['Fail Mode']||'',testName,u.failPin,...details,coords?.stripId,coords?.x,coords?.y,...tests.map(t=>u.results?.[t]||'')];
  values.forEach((value,j)=>put(col(12+j)+(head+1+i),value,j===0?'M11':j<=2?'N11':'W11'));
 });
 const maxCol=12+Math.max(headers.length,unitHeaders.length)-1,maxRow=Math.max(27,head+units.length);
 const dimension=d.getElementsByTagNameNS(NS,'dimension')[0];dimension?.setAttribute('ref','B1:'+col(maxCol)+maxRow);
 const cols=d.getElementsByTagNameNS(NS,'cols')[0],existing=[...cols.children];
 const tail=existing.at(-1);
 if(Number(tail.getAttribute('max'))>maxCol+1)tail.setAttribute('max',String(maxCol+1));
 const detailWidths=[20,28,24,24,18,10,10,18,9,9];
 for(const c of [...cols.children])if(Number(c.getAttribute('min'))>=15)cols.removeChild(c);
 for(let i=15;i<=maxCol+1;i++){
  const column=element('col');
  column.setAttribute('min',i);column.setAttribute('max',i);
  column.setAttribute('width',detailWidths[i-15]??16);
  column.setAttribute('customWidth','1');cols.append(column);
 }
 const wb=parse(await zip.file('xl/workbook.xml').async('string')),rels=parse(await zip.file('xl/_rels/workbook.xml.rels').async('string')),ct=parse(await zip.file('[Content_Types].xml').async('string'));
 let calc=wb.getElementsByTagNameNS(NS,'calcPr')[0];if(!calc){calc=wb.createElementNS(NS,'calcPr');wb.documentElement.appendChild(calc);}calc.setAttribute('calcMode','auto');calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');
 const defined=[...wb.getElementsByTagNameNS(NS,'definedName')].find(e=>e.getAttribute('name')==='_xlnm.Print_Area'&&e.getAttribute('localSheetId')==='0');if(defined)defined.textContent="'FA 분석 의뢰서'!$B$1:$"+col(maxCol)+'$'+maxRow;
 if(blank){
  zip.file('xl/worksheets/sheet1.xml',xml(d));
  zip.file('xl/workbook.xml',xml(wb));
  return zip.generateAsync({type:'uint8array'});
 }
 // Keep the legacy column positions so older manual Strip coordinates can round-trip.
 const rows=[['Unit','Lot','','','','Strip ID','X','Y','','','','Original Unit','FA Request ID','Manual Strip Position','PDF Lot Summary rows'],...units.map(u=>['UNIT#'+u.number,u.lot,'','','',u.manualPosition?.stripId||'',u.manualPosition?.x??'',u.manualPosition?.y??'','','','',u.sourceUnit||'',requestId,u.manualPosition?JSON.stringify(u.manualPosition):''])];
 rows[1]||=[];
 rows[1][12]=requestId;
 rows[1][14]=summaries.flatMap((summary,i)=>summary.reported?[i+1]:[]).join(',');
 function addSheet(name,file,rid,rows,widths=[]){
  const sheetXml=parse('<worksheet xmlns="'+NS+'"><sheetData/></worksheet>');
  const sheetData=sheetXml.getElementsByTagNameNS(NS,'sheetData')[0];
  const create=tag=>sheetXml.createElementNS(NS,tag);
  if(widths.length){
   const columns=create('cols');
   widths.forEach((width,index)=>{
    const column=create('col');
    for(const [key,value] of Object.entries({min:index+1,max:index+1,width,customWidth:1}))column.setAttribute(key,value);
    columns.append(column);
   });
   sheetXml.documentElement.insertBefore(columns,sheetData);
  }
  rows.forEach((values,i)=>{
   const row=create('row');
   row.setAttribute('r',i+1);
   values.forEach((value,j)=>{
    const cell=create('c'),inline=create('is'),text=create('t');
    cell.setAttribute('r',col(j)+(i+1));
    cell.setAttribute('t','inlineStr');
    text.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
    text.textContent=String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'');
    inline.append(text);cell.append(inline);row.append(cell);
   });
   sheetData.append(row);
  });
  const sheets=wb.getElementsByTagNameNS(NS,'sheets')[0],sheet=wb.createElementNS(NS,'sheet');
  const sid=Math.max(...[...sheets.children].map(s=>Number(s.getAttribute('sheetId'))))+1;
  sheet.setAttribute('name',name);sheet.setAttribute('sheetId',sid);sheet.setAttributeNS(REL,'r:id',rid);sheets.append(sheet);
  const relation=rels.createElementNS(rels.documentElement.namespaceURI,'Relationship');
  relation.setAttribute('Id',rid);relation.setAttribute('Type',REL+'/worksheet');relation.setAttribute('Target','worksheets/'+file);rels.documentElement.append(relation);
  const override=ct.createElementNS(ct.documentElement.namespaceURI,'Override');
  override.setAttribute('PartName','/xl/worksheets/'+file);override.setAttribute('ContentType','application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');ct.documentElement.append(override);
  zip.file('xl/worksheets/'+file,xml(sheetXml));
 }
 addSheet('FA Unit Link','fa-unit-link.xml','rIdFAUnitLink',rows);
 if(reports.length){
  const data=[['Item','FA Report']];
  for(const report of [...reports].sort((a,b)=>b.savedAt.localeCompare(a.savedAt))){
   data.push(['PDF',report.name],['FA No.',report.reportNo],['Report date',report.date]);
   for(const [label,value] of [['Background',report.background],['FA Summary',report.summary]]){
    data.push(...value.split('\n').map((line,index)=>[index?'':label,line]));
   }
   data.push([]);
  }
  addSheet('FA Report','fa-report.xml','rIdFAReport',data,[18,110]);
 }
 zip.file('xl/worksheets/sheet1.xml',xml(d));zip.file('xl/workbook.xml',xml(wb));zip.file('xl/_rels/workbook.xml.rels',xml(rels));zip.file('[Content_Types].xml',xml(ct));return zip.generateAsync({type:'uint8array'});
}
async function downloadForm(record,requestId,name,options){
 const response=await fetch('template-v78.xlsx');
 if(!response.ok)throw Error('FA 기본 양식을 읽지 못했습니다.');
 const bytes=await buildRequest(record,requestId,await response.arrayBuffer(),options);
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const link=document.createElement('a');link.href=url;link.download=name;link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function exportRequest(record,requestId,positions,reports){
 return downloadForm(record,requestId,FACore.requestFilename(record),{positions,reports});
}

export function exportTemplate(){
 const record={date:'',fields:{},devices:[],lots:[],summaries:[],units:Array.from({length:20},(_,i)=>({sourceUnit:'UNIT#'+(i+1)}))};
 return downloadForm(record,'','FA Req_YYMMDD_Device No_lot.LotNo(NDFA)_Qtyea.xlsx',{blank:true});
}
