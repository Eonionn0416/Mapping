import {openPdfDocument,reportsForRequest,reportFile} from './fa-report.js?v=20261231-fa-merge';

export function mountReports(panel) {
 const $ = id=>panel.querySelector('#'+id);
 const status=$('faReportStatus');
 const result=$('faReportResult'),list=$('faReportList');
 const savedMessage='이 브라우저에 저장됩니다.';
 let context, reports=[];
 let preview;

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
 function render(selectedId=reports[0]?.id){
  preview?.close();
  preview=null;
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
  preview=renderPdf(report);
  const columns=add(result,'div');
  columns.className='fa-report-texts';
  for(const [title,value] of [['Background',report.background],['FA Summary',report.summary]]){
   const column=add(columns,'div');
   add(column,'h4',title);
   add(column,'pre',value||'—');
  }
 }
 function renderPdf(report){
  const box=add(result,'section'),toolbar=add(box,'div');
  box.className='fa-pdf-preview';
  toolbar.className='actions';
  const prev=button(toolbar,'이전 페이지',()=>void showPage(number-1));
  const next=button(toolbar,'다음 페이지',()=>void showPage(number+1));
  const pageStatus=add(toolbar,'span','PDF 불러오는 중…');
  pageStatus.setAttribute('role','status');
  const canvas=add(box,'canvas');
  canvas.hidden=true;
  let number=1,pdf,task,closed=false,drawing=false;
  function controls(){
   prev.disabled=closed||drawing||!pdf||number<=1;
   next.disabled=closed||drawing||!pdf||number>=pdf.numPages;
  }
  async function showPage(pageNumber){
   drawing=true;
   controls();
   try{
    const page=await pdf.getPage(pageNumber);
    if(closed)return;
    const base=page.getViewport({scale:1}),width=Math.min(1100,Math.max(300,box.clientWidth));
    const viewport=page.getViewport({scale:width/base.width});
    const pixelRatio=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.ceil(viewport.width*pixelRatio);
    canvas.height=Math.ceil(viewport.height*pixelRatio);
    canvas.style.width=viewport.width+'px';
    await page.render({canvas,viewport,transform:[pixelRatio,0,0,pixelRatio,0,0]}).promise;
    if(closed)return;
    number=pageNumber;
    canvas.hidden=false;
    pageStatus.textContent=number+' / '+pdf.numPages+' 페이지';
   }catch(error){if(!closed)pageStatus.textContent='PDF 미리보기를 표시하지 못했습니다.';}
   finally{drawing=false;controls();}
  }
  controls();
  void (async()=>{
   try{
    const file=await reportFile(report.id);
    if(closed)return;
    if(!file)throw Error('저장된 PDF가 없습니다.');
    task=await openPdfDocument(await file.arrayBuffer());
    if(closed){await task.destroy();return;}
    pdf=await task.promise;
    if(!closed)await showPage(1);
   }catch(error){if(!closed)pageStatus.textContent='PDF 미리보기를 표시하지 못했습니다.';}
  })();
  return {close(){closed=true;if(task)void task.destroy().catch(()=>{});}};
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
  const loaded=await reportsForRequest(target.id,target.aliases);
  if(context!==target)return;
  reports=loaded;
  render(selectedId);
 }
 function openRequest(requestId,aliases=[]){
  if(context?.id===requestId&&context.aliases.join('|')===aliases.join('|')){
   void load(context).catch(error=>{if(context?.id===requestId)status.textContent=error.message;});
   return;
  }
  context=requestId?{id:requestId,aliases}:null;
  const target=context;
  reports=[];
  render();
  status.textContent=savedMessage;
  if(target)load(target).catch(error=>{if(context===target)status.textContent=error.message;});
 }
 return {openRequest};
}
