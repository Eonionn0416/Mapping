const pdfBase = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/';
const backgroundHeading = /^(?:background|failure\s+history|problem\s+description|问题描述|問題描述|분석\s*배경)(?=\s*[:：]|$)/i;
const summaryHeading = /^(?:fa\s+sum(?:mary)?|failure\s+analysis\s+summary|analysis\s+summary|fa\s*分析|分析总结|분석\s*(?:요약|결과)|conclusions?)(?=\s*[:：]|$)/i;
const maxSection = 24000;

function pageLines(items) {
 const lines = [];
 for (const item of items) {
  if (!item.str?.trim()) continue;
  const [, , , , x, y] = item.transform;
  let line = lines.find(row => Math.abs(row.y - y) < 2.5);
  if (!line) lines.push(line = {y, items:[]});
  line.items.push({x, end:x + item.width, text:item.str.trim()});
 }
 return lines.sort((a,b)=>b.y-a.y).map(({items})=>{
  let previous;
  return items.sort((a,b)=>a.x-b.x).map(part=>{
   const separator = !previous ? '' : part.x-previous.end > 12 ? '  |  ' : ' ';
   previous=part;
   return separator+part.text;
  }).join('');
 });
}

function sectionText(pages, heading, stop) {
 return pages.flatMap((lines,index)=>{
  const start=lines.findIndex(line=>heading.test(line));
  if (start < 0) return [];
  const first=lines[start].replace(heading,'').replace(/^\s*[:：]\s*/,'').trim();
  const following=lines.slice(start+1);
  const end=following.findIndex(line=>stop.test(line));
  const content=[first,...(end<0?following:following.slice(0,end))].filter(Boolean);
  return content.length ? ['[p. '+(index+1)+']\n'+content.join('\n')] : [];
 }).join('\n\n').slice(0,maxSection);
}

export function extractReport(pages) {
 const clean = pages.map((lines,index)=>lines.map(line=>line.trim()).filter(line=>line&&line!==String(index+1)&&!/(?:stats\s*chippac|jcet\s*group)\s+confidential/i.test(line)));
 const cover = (clean[0]||[]).join(' ');
 const reportNo = cover.match(/\bFA\s*#\s*([\w-]+(?:\s*\(\s*rev\.?\s*[\w.-]+\s*\))?)/i)?.[1]||'';
 const date = cover.match(/\b(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+20\d{2})\b/i)?.[0]||'';
 return {
  reportNo,date,background:sectionText(clean,backgroundHeading,summaryHeading),
  summary:sectionText(clean,summaryHeading,backgroundHeading)
 };
}

export async function readReport(bytes) {
 const pdfjs = await import(pdfBase+'legacy/build/pdf.min.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc = pdfBase+'legacy/build/pdf.worker.min.mjs';
 const task=pdfjs.getDocument({
  data:new Uint8Array(bytes).slice(),isEvalSupported:false,standardFontDataUrl:pdfBase+'standard_fonts/',
  cMapUrl:pdfBase+'cmaps/'
 });
 try{
  const pdf=await task.promise, pages=[];
  for(let number=1;number<=pdf.numPages;number++){
   const page=await pdf.getPage(number);
   pages.push(pageLines((await page.getTextContent()).items));
  }
  return extractReport(pages);
 }finally{await task.destroy();}
}

let connection;
function db() {
 if(!connection)connection=new Promise((resolve,reject)=>{
  const request=indexedDB.open('QAFAReports',1);
  request.onupgradeneeded=()=>{
   request.result.createObjectStore('reports',{keyPath:['requestId','id']}).createIndex('request','requestId');
   request.result.createObjectStore('files');
  };
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 }).catch(error=>{connection=null;throw error;});
 return connection;
}
async function transaction(stores,mode,run) {
 const database=await db();
 return new Promise((resolve,reject)=>{
  const tx=database.transaction(stores,mode);
  const result=run(tx);
  tx.oncomplete=()=>resolve(result?.result);
  tx.onabort=()=>reject(tx.error||Error('FA Report 저장소 작업이 중단됐습니다.'));
 });
}
export function reportList(requestId) {
 return transaction('reports','readonly',tx=>tx.objectStore('reports').index('request').getAll(requestId));
}
export function reportFile(id) {
 return transaction('files','readonly',tx=>tx.objectStore('files').get(id));
}
export function clearReports() {
 return transaction(['reports','files'],'readwrite',tx=>{
  tx.objectStore('reports').clear();
  tx.objectStore('files').clear();
 });
}
export function saveReport(report,file) {
 return transaction(['reports','files'],'readwrite',tx=>{
  tx.objectStore('files').put(file,report.id);
  tx.objectStore('reports').put(report);
 });
}
