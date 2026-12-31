const norm = value=>String(value??'').trim().toUpperCase().replace(/\s+/g,'');
const customerKey=value=>({SANDISK:'SAN',SAN2:'SAN',AUSTIN:'BDR',AST:'BDR','BSP(BROADCOM)':'BSP',BROADCOM:'BSP'})[norm(value)]||norm(value);
const lotKey=value=>norm(value).replace(/^(U?\d{8})(?:HB|SB|BIN)\d+(?::\d+(?:EA|PCS)?)?$/,'$1');
const dateKey=record=>/^\d{4}-\d{2}-\d{2}$/.test(record.date||'')?record.date:'';
const nonempty=value=>value!=null&&value!=='';
const sameLot=(a,b)=>a.lots.some(lot=>b.lots.some(other=>lotKey(lot)===lotKey(other)));

export function matchingRequests(versions,record){
 if(!record.lots.length)return [];
 const matching=versions.filter(version=>{
  const other=version.record;
  return (!record.customer||!other.customer||customerKey(record.customer)===customerKey(other.customer))&&sameLot(record,other);
 });
 if(!record.customer&&new Set(matching.map(version=>customerKey(version.record.customer)).filter(Boolean)).size>1)return [];
 return matching;
}

function mergeFields(previous,incoming,root,earlier,later,dates,previousDates,incomingDates) {
 const result={...previous};
 for(const [name,value] of Object.entries(incoming||{})){
  if(!nonempty(value))continue;
  const path=JSON.stringify([...root,name]);
  if(value&&typeof value==='object'&&!Array.isArray(value)){
   result[name]=mergeFields(previous?.[name],value,[...root,name],earlier,later,dates,previousDates,incomingDates);
  }else{
   const from=incomingDates[path]??later;
   if(!nonempty(previous?.[name])||from>=(previousDates[path]??earlier)){
    result[name]=value;
    dates[path]=from;
   }
  }
 }
 return result;
}

const summaryKey=row=>JSON.stringify([lotKey(row.lot),norm(row.flow).replace(/^FLOW(?=FT)/,''),norm(row.retest)]);
const unitKey=row=>JSON.stringify([lotKey(row.lot),norm(row.sourceUnit).replace(/^UNIT#?/, '')]);
function mergeRows(previous,incoming,key,merge){
 const groups=new Map(previous.map(row=>[key(row),row]));
 for(const row of incoming){
  const id=key(row);
  groups.set(id,merge(groups.get(id),row,id));
 }
 return [...groups.values()];
}

export function mergeFARecords(previous,incoming){
 if(!previous)return incoming;
 const oldDate=dateKey(previous),newDate=dateKey(incoming);
 const previousDates=previous.fieldDates||{},incomingDates=incoming.fieldDates||{};
 const fieldDates={...previousDates};
 const merge=(a,b,path)=>mergeFields(a,b,path,oldDate,newDate,fieldDates,previousDates,incomingDates);
 const {fields,summaries,units,lots,devices,warnings,sourceFile,originalFile,sourceHash,originalAsset,sourceSheet,sourceCells,pdfOrigin,mergedRequestIds,pdfIntakes,pdfFieldsV2,fieldDates:ignored,...scalars}=incoming;
 const old=merge(previous,scalars,[]);
 const source=newDate>=oldDate?incoming:previous;
 const metadata={};
 for(const key of ['sourceFile','originalFile','sourceHash','originalAsset','sourceSheet','sourceCells','pdfOrigin'])metadata[key]=source[key];
 const lotMap=new Map(previous.lots.map(lot=>[lotKey(lot),lot]));
 for(const lot of lots)lotMap.set(lotKey(lot),lotMap.get(lotKey(lot))||lot);
 const canonical=day=>day.units.map(unit=>({...unit,lot:unit.lot||(day.lots.length===1?day.lots[0]:'')}));
 return {...old,...metadata,fields:merge(previous.fields,fields,['fields']),
  lots:[...lotMap.values()],devices:[...new Set([...source.devices,...(source===incoming?previous.devices:devices)])],
  summaries:mergeRows(previous.summaries,summaries,summaryKey,(a,b,id)=>merge(a,b,['summary',id])),
  units:mergeRows(canonical(previous),canonical(incoming),unitKey,(a,b,id)=>merge(a,b,['unit',id])),
  fieldDates,mergedRequestIds:[...new Set([...(previous.mergedRequestIds||[]),...(mergedRequestIds||[])])],
  pdfIntakes:[...new Set([...(previous.pdfIntakes||[]),...(pdfIntakes||[])])],
  pdfFieldsV2:[...new Set([...(previous.pdfFieldsV2||[]),...(pdfFieldsV2||[])])],
  warnings:[...new Set([...(previous.warnings||[]),...(warnings||[])])]};
}
