import {rows,loadDocument} from '../../shared/qa-cloud.js?v=85';
import {createDocumentViewer} from './document-viewer.js?v=20261215';
const query=new URLSearchParams(location.search);
const viewer=createDocumentViewer(document,()=>query.get('template')||'');
try{
 const token=query.get('selection');
 let entry;
 if(token){
  entry=window.opener?.AIBISelectedDocumentPage?.(token,window);
  if(!entry)throw Error('비교 탭에서 문서 조회를 다시 열어 주세요.');
 }else{
  const id=query.get('id');
  if(!id)throw Error('비교 페이지에서 문서를 선택하세요.');
  const record=(await rows('aibiDocuments')).find(r=>r.id===id);
  if(!record)throw Error('이 문서를 찾을 수 없습니다.');
  const title=[record.kind,record.number,'(Rev '+record.revision+')',record.nickname].filter(Boolean).join(' ');
  entry={title,read:()=>loadDocument(record)};
 }
 document.title=entry.title;
 await viewer(entry.title,entry.read);
}catch(error){document.getElementById('viewStatus').textContent='문서 조회 실패 · '+error.message;}
