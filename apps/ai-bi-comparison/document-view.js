import {rows,loadDocument} from '../../shared/qa-cloud.js?v=85';
import {createDocumentViewer} from './document-viewer.js?v=20261215';
const query=new URLSearchParams(location.search);
const viewer=createDocumentViewer(document,()=>query.get('template')||'');
try{
 const id=query.get('id');
 if(!id)throw Error('선택한 문서가 없습니다. 비교 페이지에서 문서를 선택하세요.');
 const record=(await rows('aibiDocuments')).find(r=>r.id===id);
 if(!record)throw Error('이 문서를 찾을 수 없습니다.');
 const title=[record.kind,record.number,'(Rev '+record.revision+')',record.nickname].filter(Boolean).join(' ');
 document.title=title;
 await viewer(title,()=>loadDocument(record));
}catch(error){document.getElementById('viewStatus').textContent='문서 조회 실패 · '+error.message;}
