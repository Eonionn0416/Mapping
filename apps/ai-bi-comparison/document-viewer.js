export function createDocumentViewer(root, template){
 const find=id=>root.querySelector('#'+id);
 const title=find('singleTitle'), status=find('viewStatus'), body=find('singleBody');
 const sheet=find('singleSheet'), process=find('singleProcess');
 let book, request=0;

 function render(reset=false){
  try{
   const rows=book[sheet.value]||[];
   const sections=AIBIComparison.sections(rows,{processTemplate:template()}).filter(s=>s.header||s.rows.length);
   const previous=reset?'':process.value;
   process.replaceChildren(new Option('전체 공정',''),...sections.map((s,i)=>new Option(s.title,String(i))));
   process.value=previous;
   if(process.selectedIndex<0)process.value='';
   body.innerHTML=sections.filter((_,i)=>!process.value||String(i)===process.value).map(section=>
    `<article class="single-process-card"><h3>${escapeHTML(section.title)}</h3>${blockTable({sheet:sheet.value,before:section,beforeLayout:rows.layout,changes:[]},'before')}</article>`
   ).join('')||'<p>표시할 내용이 없습니다.</p>';
   status.textContent=sections.filter(s=>s.header).length+'개 공정 · '+sheet.value;
  }catch(error){status.textContent='문서 표시 실패 · '+error.message;}
 }

 sheet.onchange=()=>render(true);
 process.onchange=()=>render();
 return async function show(name,read){
  const token=++request;
  title.textContent=name;
  status.textContent='문서를 불러오는 중입니다.';
  sheet.disabled=process.disabled=true;
  sheet.replaceChildren();process.replaceChildren();body.replaceChildren();
  try{
   const loaded=await read();
   if(token!==request)return;
   book=loaded;
   sheet.replaceChildren(...Object.keys(book).map(n=>new Option(n,n)));
   sheet.disabled=process.disabled=false;
   render(true);
  }catch(error){if(token===request)status.textContent='문서 조회 실패 · '+error.message;}
 };
}
