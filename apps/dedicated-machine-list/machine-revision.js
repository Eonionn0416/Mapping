import {aiProcessInfo,leadNumber} from './machine-core.js?v=20261208-revision';

const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const docRel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkgRel='http://schemas.openxmlformats.org/package/2006/relationships';
const pkgType='http://schemas.openxmlformats.org/package/2006/content-types';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const headers=['Process','Stage','Machine/Model','Oper Code','Qual Tool','Machine/Model','TBD'];

function sheetXml(rows){
 const columns=[34,20,28,16,19,28,35];
 return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  +'<worksheet xmlns="'+main+'"><cols>'+columns.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('')
  +'</cols><sheetData>'+rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,c)=>value==null||value===''?'':
   '<c r="'+String.fromCharCode(65+c)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+esc(value)+'</t></is></c>').join('')+'</row>').join('')
  +'</sheetData></worksheet>';
}

export async function revisedWorkbook(bytes,catalog,loadDocument,sections){
 const zip=await JSZip.loadAsync(bytes);
 async function xml(path){
  const entry=zip.file(path);
  if(!entry)throw Error('원본 .xlsx 파일 구조를 확인할 수 없습니다.');
  const document=new DOMParser().parseFromString(await entry.async('string'),'application/xml');
  if(document.querySelector('parsererror'))throw Error(path+' XML을 읽을 수 없습니다.');
  return document;
 }
 const [workbook,rels,types]=await Promise.all([xml('xl/workbook.xml'),xml('xl/_rels/workbook.xml.rels'),xml('[Content_Types].xml')]);
 const sheets=workbook.getElementsByTagNameNS(main,'sheets')[0];
 const existing=[...sheets.children];
 const known=new Set(['MTK',...existing.map(sheet=>sheet.getAttribute('name').trim().toUpperCase())]);
 const ids=new Set([...rels.documentElement.children].map(rel=>rel.getAttribute('Id')));
 let id=Math.max(0,...existing.map(el=>Number(el.getAttribute('sheetId'))||0));
 const added=[];
 for(const [customer,records] of catalog){
  if(known.has(customer))continue;
  const devices=new Map();
  for(const {record,prefixes} of records){
   const info=aiProcessInfo(await loadDocument(record),sections);
   const leads=info.leads.length?info.leads:[leadNumber(record.number.split('-')[2])];
   for(const device of prefixes)for(const lead of leads){
    const key=JSON.stringify([device,lead]);
    if(!devices.has(key))devices.set(key,new Map());
    for(const op of info.operations)devices.get(key).set(JSON.stringify([op.code,op.name]),op);
   }
  }
  if(!devices.size)continue;
  const rows=[];
  for(const [key,operations] of devices){
   const [device,lead]=JSON.parse(key);
   rows.push(['QA Customer',customer,'Device',device,'LD',lead],headers,
    ...[...operations.values()].map(op=>[op.name,'','',op.code]),['Status'],[]);
  }
  do{id++;}while(ids.has('rId'+id)||zip.file('xl/worksheets/qa-machine-'+id+'.xml'));
  const rid='rId'+id,target='worksheets/qa-machine-'+id+'.xml';
  const sheet=workbook.createElementNS(main,'sheet');
  sheet.setAttribute('name',customer);sheet.setAttribute('sheetId',String(id));sheet.setAttributeNS(docRel,'r:id',rid);
  sheets.append(sheet);
  const rel=rels.createElementNS(pkgRel,'Relationship');
  rel.setAttribute('Id',rid);rel.setAttribute('Type',docRel+'/worksheet');rel.setAttribute('Target',target);
  rels.documentElement.append(rel);
  const type=types.createElementNS(pkgType,'Override');
  type.setAttribute('PartName','/xl/'+target);
  type.setAttribute('ContentType','application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
  types.documentElement.append(type);
  zip.file('xl/'+target,sheetXml(rows));
  added.push(customer);
 }
 if(!added.length)return {added,blob:new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})};
 const serializer=new XMLSerializer();
 for(const [path,doc] of [['xl/workbook.xml',workbook],['xl/_rels/workbook.xml.rels',rels],['[Content_Types].xml',types]]){
  zip.file(path,serializer.serializeToString(doc));
 }
 return {added,blob:await zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})};
}
