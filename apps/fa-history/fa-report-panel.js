import {readReport,reportList,reportFile,saveReport} from './fa-report.js?v=20261231';

export function mountReports(panel, hash) {
 const $ = id=>panel.querySelector('#'+id);
 const status=$('faReportStatus'),form=$('faReportDraft'),cancel=$('faReportCancel');
 const submit=form.querySelector('button[type=submit]');
 const result=$('faReportResult'),list=$('faReportList');
 const background=$('faReportBackground'),summary=$('faReportSummary');
 const savedMessage='이 브라우저에 저장됩니다.';
 let context, draft, reports=[], queue=[], reading=false, saving=false;

 function add(parent,tag,text) {
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  parent.append(el);
  return el;
 }
 function button(parent,text,action){
  const el=add(parent,'button',text);
  el.type='button';
  el.className='secondary';
  el.onclick=action;
  return el;
 }
 function clearDraft(){
  form.hidden=true;
  draft=null;
 }
 function render(selectedId=reports[0]?.id){
  list.replaceChildren();
  result.replaceChildren();
  if(!reports.length)return;
  const table=add(list,'table'),head=add(add(table,'thead'),'tr'),body=add(table,'tbody');
  for(const label of ['보고서','FA No.','보고일','PDF'])add(head,'th',label);
  for(const report of reports){
   const row=add(body,'tr');
   button(add(row,'td'),report.name,()=>render(report.id)).setAttribute('aria-pressed',String(selectedId===report.id));
   add(row,'td',report.reportNo||'—');
   add(row,'td',report.date||'—');
   button(add(row,'td'),'원본 열기',()=>openPdf(report));
  }
  const report=reports.find(item=>item.id===selectedId);
  if(!report)return;
  const columns=add(result,'div');
  columns.className='fa-report-texts';
  for(const [title,value] of [['Background',report.background],['FA Summary',report.summary]]){
   const column=add(columns,'div');
   add(column,'h4',title);
   add(column,'pre',value||'—');
  }
 }
 async function openPdf(report){
  const tab=window.open('','_blank');
  if(!tab){status.textContent='PDF를 열려면 팝업을 허용해 주세요.';return;}
  tab.opener=null;
  try{
   const file=await reportFile(report.id);
   if(!file)throw Error('저장된 PDF가 없습니다.');
   const url=URL.createObjectURL(file);
   tab.location.replace(url);
   setTimeout(()=>URL.revokeObjectURL(url),300000);
  }catch(error){tab.close();status.textContent=error.message;}
 }
 async function load(target, selectedId){
  const loaded=(await reportList(target.id)).sort((a,b)=>b.savedAt.localeCompare(a.savedAt));
  if(context!==target)return;
  reports=loaded;
  render(selectedId);
 }
 async function processNext(){
  if(!context||!queue.length||reading||saving||draft)return;
  const file=queue.shift(),target=context;
  reading=true;
  status.textContent='PDF에서 결과를 읽는 중…';
  try{
   const bytes=await file.arrayBuffer();
   if(new TextDecoder().decode(bytes.slice(0,8)).indexOf('%PDF-')!==0)throw Error('PDF 파일을 선택해 주세요.');
   const id=await hash(bytes);
   const existing=(await reportList(target.id)).find(report=>report.id===id);
   let extracted=existing;
   if(!extracted){
    try{extracted=await readReport(bytes);}
    catch(error){console.warn('FA PDF text extraction failed',error);extracted={};}
   }
   if(context!==target)return;
   const {reportNo='',date=''}=extracted;
   draft={file,report:{id,requestId:target.id,name:file.name,reportNo,date}};
   background.value=extracted.background||'';
   summary.value=extracted.summary||'';
   $('faReportDraftInfo').textContent=[file.name,reportNo,date].filter(Boolean).join(' · ');
   const missing=[!background.value&&'Background',!summary.value&&'FA Summary'].filter(Boolean);
   status.textContent=missing.length?missing.join(' / ')+' 텍스트를 찾지 못했습니다.':'추출한 결과를 반영할 수 있습니다.';
   form.hidden=false;
  }catch(error){if(context===target)status.textContent=error.message;}
  finally{if(context===target){reading=false;if(queue.length&&!draft)void processNext();}}
 }
 cancel.onclick=()=>{clearDraft();status.textContent=savedMessage;void processNext();};
 form.onsubmit=async event=>{
  event.preventDefault();
  if(!draft||saving)return;
  const target=context, {file,report}=draft;
  saving=true;
  submit.disabled=cancel.disabled=true;
  try{
   await saveReport({...report,background:background.value.trim(),summary:summary.value.trim(),savedAt:new Date().toISOString()},new Blob([file],{type:'application/pdf'}));
   if(context!==target)return;
   await load(target,report.id);
   if(context!==target)return;
   clearDraft();
   status.textContent='FA 결과 반영 완료 · '+savedMessage;
  }catch(error){if(context===target)status.textContent=error.message;}
  finally{if(context===target){saving=false;submit.disabled=cancel.disabled=false;if(!draft)void processNext();}}
 };
 function openRequest(requestId){
  if(context?.id===requestId)return;
  context=requestId?{id:requestId}:null;
  const target=context;
  clearDraft();
  queue=[];
  reading=saving=false;
  submit.disabled=cancel.disabled=false;
  reports=[];
  render();
  status.textContent=savedMessage;
  if(target)load(target).catch(error=>{if(context===target)status.textContent=error.message;});
 }
 return {openRequest,attach(files){queue.push(...files);void processNext();}};
}
