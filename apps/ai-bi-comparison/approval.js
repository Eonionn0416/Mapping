const key=value=>String(value??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const scalarFields=new Set(['CPBLNO','CUSTBONDINGNO','SCKBONDINGNO','DEVICE','POD','UOD','SOD','MK','BOM','NICKNAME']);
const first=row=>Object.values(row.cells)[0];

export function nextRevision(value){
 const chars=String(value).trim().toUpperCase().split('');
 if(!/^[A-Z]+$/.test(chars.join('')))throw Error('원본의 영문 Revision을 확인하세요.');
 for(let i=chars.length-1;i>=0;i--){
  if(chars[i]!=='Z'){
   chars[i]=String.fromCharCode(chars[i].charCodeAt(0)+1);
   return chars.join('');
  }
  chars[i]='A';
 }
 return 'A'+chars.join('');
}

function splitSheet(rows,options){
 const [meta,...process]=AIBIComparison.sections(rows,options);
 const firstProcess=process[0]?.header.r??Infinity;
 return {meta:meta.rows,process:rows.filter(row=>row.r>=firstProcess),layout:rows.layout||{}};
}

function blockRanges(rows,layout){
 const ranges=new Map();
 for(const name of ['SAPCODE','PCB']){
  const start=rows.find(row=>key(first(row))===name);
  const entries=name==='PCB'?rows.filter(row=>Object.values(row.cells).some(value=>/^PCB\s*\d+\s*:/i.test(String(value)))):[];
  if(!start&&!entries.length)continue;
  const initial=start?.r??entries[0].r;
  const anchorMerge=start&&(layout.merges||[]).find(range=>range.s.r+1===initial&&range.s.c===XLSX.utils.decode_col(Object.keys(start.cells)[0]));
  let end=Math.max(initial,anchorMerge?anchorMerge.e.r+1:initial,...entries.map(row=>row.r));
  if(name==='SAPCODE'&&!anchorMerge){
   for(const row of rows.filter(row=>row.r>initial)){
    if(!Object.values(row.cells).some(value=>/^\s*:\s*\S/.test(String(value))))break;
    end=row.r;
   }
  }
  ranges.set(name,{start:initial,end});
 }
 return ranges;
}

const address=s=>XLSX.utils.decode_cell(s);
function setCell(rows,at,value){
 const {r,c}=address(at);
 let row=rows.find(row=>row.r===r+1);
 if(!row){row={r:r+1,cells:{}};rows.push(row);}
 if(value==='')delete row.cells[XLSX.utils.encode_col(c)];
 else row.cells[XLSX.utils.encode_col(c)]=value;
}

function buildSheet(original,draft,identity,revision,options){
 const old=splitSheet(original,options),fresh=splitSheet(draft,options);
 const oldFields=AIBIComparison.metadataFields(old.meta,old.layout).fields;
 const newFields=AIBIComparison.metadataFields(fresh.meta,fresh.layout).fields;
 const updated=old.meta.map(row=>({...row,cells:{...row.cells}}));
 const added=[];
 for(const field of scalarFields){
  const incoming=newFields.get('|'+field);
  if(!incoming)continue;
  const previous=oldFields.get('|'+field)||[];
  for(const [index,{name,value}] of incoming.entries()){
   const target=previous[index];
   if(!target){if(value)added.push({A:name,B:value});continue;}
   const cell=target.cell!==target.labelCell?target.cell:
    ['CPBLNO','CUSTBONDINGNO','SCKBONDINGNO'].includes(field)?XLSX.utils.encode_cell({...address(target.cell),r:address(target.cell).r+1}):
    XLSX.utils.encode_cell({...address(target.cell),c:address(target.cell).c+1});
   setCell(updated,cell,value);
  }
 }
 const marker=AIBIComparison.documentInfo({document:old.meta}).ai.filter(entry=>{
  const info=QACatalog.revisionInfo(entry.value);
  return QACatalog.norm(info.number)===QACatalog.norm(identity.number)&&info.revision===identity.revision;
 });
 for(const cell of marker)setCell(updated,cell.cell,identity.number+'('+revision+')');
 const oldBlocks=blockRanges(old.meta,old.layout),newBlocks=blockRanges(fresh.meta,fresh.layout);
 const replacements=[...newBlocks].filter(([name])=>oldBlocks.has(name))
  .map(([name,range])=>({from:oldBlocks.get(name),to:range})).sort((a,b)=>a.from.start-b.from.start);
 const rows=[],merges=[];
 let cursor=1;
 function append(source,layout,from,to){
  if(!Number.isFinite(from)||!Number.isFinite(to)||to<from)return;
  const shift=cursor-from;
  for(const row of source)if(row.r>=from&&row.r<=to)rows.push({r:row.r+shift,cells:{...row.cells}});
  for(const {s,e} of layout.merges||[]){
   if(s.r+1>=from&&e.r+1<=to)merges.push({s:{...s,r:s.r+shift},e:{...e,r:e.r+shift}});
  }
  cursor+=to-from+1;
 }
 let from=1;
 for(const change of replacements){
  if(change.from.start<from)throw Error('SAP Code와 PCB 범위가 겹칩니다. 승인 전에 표 범위를 확인하세요.');
  append(updated,old.layout,from,change.from.start-1);
  append(fresh.meta,fresh.layout,change.to.start,change.to.end);
  from=change.from.end+1;
 }
 append(updated,old.layout,from,Math.max(0,...updated.map(row=>row.r)));
 for(const [name,range] of newBlocks)if(!oldBlocks.has(name))append(fresh.meta,fresh.layout,range.start,range.end);
 for(const cells of added)rows.push({r:cursor++,cells});
 if(fresh.process.length)append(fresh.process,fresh.layout,fresh.process[0].r,fresh.process.at(-1).r);
 rows.sort((a,b)=>a.r-b.r);
 for(const row of rows)row.cells=Object.fromEntries(Object.entries(row.cells).sort(([a],[b])=>XLSX.utils.decode_col(a)-XLSX.utils.decode_col(b)));
 rows.layout={...old.layout,merges};
 return rows;
}

export function approveWorkbook(original,draft,options={}){
 const identity=QACatalog.identify(original);
 if(!identity.number||!identity.revision||identity.ambiguous)throw Error('등록할 AI/BI No와 Revision이 있는 원본을 선택하세요.');
 if(AIBIComparison.documentInfo(draft).ai.some(item=>item.value))throw Error('AI/BI No가 없는 개정 파일만 승인할 수 있습니다.');
 const revision=nextRevision(identity.revision);
 const comparison=AIBIComparison.compare(original,draft,options);
 const matches=new Map(comparison.processSummary.filter(row=>original[row.sheet]&&draft[row.afterSheet]).map(row=>[row.sheet,row.afterSheet]));
 for(const name of Object.keys(draft))if(original[name]&&!matches.has(name))matches.set(name,name);
 if(Object.keys(draft).length===1&&Object.keys(original).length===1)matches.set(Object.keys(original)[0],Object.keys(draft)[0]);
 if(new Set(matches.values()).size!==Object.keys(draft).length)throw Error('개정본의 일부 시트를 원본에 연결하지 못했습니다.');
 const book=Object.fromEntries(Object.entries(original).map(([name,rows])=>{
  if(matches.has(name))return [name,buildSheet(rows,draft[matches.get(name)],identity,revision,options)];
  const preserved=rows.map(row=>({...row,cells:{...row.cells}}));
  preserved.layout=rows.layout;
  for(const item of AIBIComparison.documentInfo({[name]:rows}).ai){
   const info=QACatalog.revisionInfo(item.value);
   if(QACatalog.norm(info.number)===QACatalog.norm(identity.number)&&info.revision===identity.revision)setCell(preserved,item.cell,identity.number+'('+revision+')');
  }
  return [name,preserved];
 }));
 const result=QACatalog.identify(book);
 if(result.ambiguous||result.number!==identity.number||result.revision!==revision)throw Error('승인본의 AI/BI 번호와 Revision을 확인할 수 없습니다.');
 return {book,identity,revision};
}
