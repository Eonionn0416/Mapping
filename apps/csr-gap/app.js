import {connection,rows,chunks,hash} from '../../shared/qa-cloud.js?v=85';
import {doc,setDoc,writeBatch,getDoc} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js';
const $=id=>document.getElementById(id),C=CSRCore,esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let state={records:[],digests:[],template:'',templateName:''},db,busy=false,editing='';
const b64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.slice(i,i+16384));return btoa(s);},bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function local(mode,action){return new Promise((resolve,reject)=>{const tx=db.transaction('state',mode),store=tx.objectStore('state'),req=action(store);tx.oncomplete=()=>resolve(req?.result);tx.onerror=()=>reject(tx.error);});}
async function persist(onLocalSaved){await local('readwrite',s=>s.put(state,'current'));onLocalSaved?.();const payload=JSON.stringify(state),digest=await hash(payload),cloud=await connection(),ref=doc(cloud,'csrVersions',digest);if(!(await getDoc(ref)).exists()){const parts=Array.from({length:Math.ceil(payload.length/90000)},(_,i)=>payload.slice(i*90000,(i+1)*90000));for(let i=0;i<parts.length;i+=300){const b=writeBatch(cloud);parts.slice(i,i+300).forEach((data,j)=>b.set(doc(cloud,'csrVersions',digest,'chunks',String(i+j)),{index:i+j,data}));await b.commit();}await setDoc(ref,{digest,chunkCount:parts.length,savedAtText:new Date().toISOString(),count:state.records.length});}return digest;}
function render(){const picker=$('customer'),previous=picker.value;picker.replaceChildren(new Option('전체 고객',''),...[...new Set(state.records.map(r=>r.customer||'MTK'))].sort().map(code=>new Option(code,code)));picker.value=previous;const q=$('query').value.trim().toLowerCase(),cat=$('category').value,customer=$('customer').value,rr=state.records.filter(r=>(!customer||(r.customer||'MTK')===customer)&&(!q||[...r.values,r.customer,r.request,r.specType,r.fastTrack,r.csrCategory].join(' ').toLowerCase().includes(q))&&(!cat||(cat==='blank'?!r.values[4]:r.values[4]===cat))).sort((a,b)=>b.values[0].localeCompare(a.values[0])||a.values[1].localeCompare(b.values[1]));$('head').innerHTML='<tr><th>Customer</th><th>eCSR</th>'+C.headers.map(h=>'<th>'+esc(h.replace(/^MTK /,''))+'</th>').join('')+'<th>편집</th></tr>';$('body').innerHTML=rr.map(r=>'<tr'+(r.trackGap&&!String(r.values[9]??'').trim()?' class="gap-pending"':'')+'><td>'+esc(r.source==='ecsr'?r.customer:'MTK')+'</td><td>'+esc(r.request)+'</td>'+r.values.map(v=>'<td><p>'+esc(v)+'</p></td>').join('')+'<td><button class="edit-link" data-key="'+esc(r.key)+'">열기 / 수정</button></td></tr>').join('');$('count').textContent=rr.length+' / '+state.records.length+' 문서';$('source').textContent=state.templateName||'CSR Excel 원본을 첨부하면 같은 양식으로 다운로드할 수 있습니다.';$('export').disabled=!state.template;}
async function cloudLoad(){if(busy)return;busy=true;try{const metas=(await rows('csrVersions')).sort((a,b)=>b.savedAtText.localeCompare(a.savedAtText));if(metas.length){const m=metas[0],parts=(await chunks('csrVersions',m.digest,'chunks')).sort((a,b)=>a.index-b.index);if(parts.length!==m.chunkCount)throw Error('CSR 저장본 일부 누락');const payload=parts.map(p=>p.data).join('');if(await hash(payload)!==m.digest)throw Error('CSR 저장본 검증 실패');state=JSON.parse(payload);await local('readwrite',s=>s.put(state,'current'));render();}$('status').textContent='Firestore 이력을 불러왔습니다.';}catch(e){$('status').textContent='현재 Local 이력 표시 · '+e.message;}finally{busy=false;}}
async function ingest(file){if(busy)throw Error('CSR 처리 중입니다.');busy=true;try{const data=new Uint8Array(await file.arrayBuffer()),digest=await hash(b64(data));if(state.digests.includes(digest)){await persist();return;}let incoming,mode;if(/\.xlsx$/i.test(file.name)){const parsed=C.workbook(data,XLSX);incoming=parsed.records;mode='workbook';state.template=b64(data);state.templateName=file.name;}else if(/\.msg$/i.test(file.name)){const msg=XLSX.CFB.read(data,{type:'array'}),get=tag=>{const e=msg.FileIndex.find(e=>e.name==='__substg1.0_'+tag);return e?new TextDecoder('utf-16le').decode(Uint8Array.from(e.content)).replace(/\0/g,''):'';};incoming=C.mail({sender:get('5D01001F')||get('0C1F001F'),subject:get('0037001F'),body:get('1000001F'),receivedAt:get('007D001F').match(/^Date:[^\S\r\n]*(.+)$/im)?.[1]});mode='mail';}else{incoming=C.mail(JSON.parse(new TextDecoder().decode(data).replace(/^\uFEFF/,'')));mode='mail';}const count=state.records.length;state.records=C.merge(state.records,incoming,mode);state.digests.push(digest);render();await persist();$('status').textContent=file.name+' · 신규 '+(state.records.length-count)+'개 · Firestore 저장 완료';}catch(e){await local('readwrite',s=>s.put(state,'current'));$('status').textContent='Local 보관 · Firestore 또는 가져오기 확인 필요: '+e.message;throw e;}finally{busy=false;}}
function attachShortcuts(){
 for(let index=5;index<C.headers.length;index++){
  const counts=new Map();
  for(const record of state.records){
   const value=String(record.values[index]??'').trim();
   if(value)counts.set(value,(counts.get(value)||0)+1);
  }
  const minimum=index<=6?1:3;
  const options=[...counts].filter(([,count])=>count>=minimum)
   .sort(([a,ac],[b,bc])=>bc-ac||a.localeCompare(b)).map(([value])=>value);
  if(!options.length)continue;
  const field=$('form').elements.namedItem('c'+index);
  const wrapper=document.createElement('div');
  wrapper.className='shortcut-field';
  const menu=document.createElement('div');
  menu.className='shortcut-menu';
  menu.hidden=true;
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label',C.headers[index]+' 추천 목록');
  field.before(wrapper);
  wrapper.append(field,menu);
  const update=()=>{
   const query=field.value.trim().toLowerCase();
   const matches=options.filter(value=>value.toLowerCase().includes(query));
   menu.replaceChildren(...matches.map(value=>{
    const button=document.createElement('button');
    button.type='button';
    button.textContent=value;
    button.onclick=()=>{field.value=value;field.focus();menu.hidden=true;};
    return button;
   }));
   menu.hidden=!matches.length;
  };
  field.addEventListener('focus',()=>{if(!field.value.trim())update();});
  field.addEventListener('click',()=>{if(!field.value.trim())update();});
  field.addEventListener('input',update);
  wrapper.addEventListener('focusout',event=>{if(!wrapper.contains(event.relatedTarget))menu.hidden=true;});
  wrapper.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&!menu.hidden){
    event.preventDefault();
    field.focus();
    menu.hidden=true;
   }
   if(event.key==='ArrowDown'&&!menu.hidden){
    const target=event.target===field?menu.firstElementChild:event.target.nextElementSibling;
    if(target){event.preventDefault();target.focus();}
   }
   if(event.key==='ArrowUp'&&menu.contains(event.target)){
    event.preventDefault();
    (event.target.previousElementSibling||field).focus();
   }
  });
 }
}
$('body').onclick=e=>{const b=e.target.closest('[data-key]');if(!b)return;editing=b.dataset.key;const r=state.records.find(r=>r.key===editing);$('editTitle').textContent=[r.request,r.values[1],r.values[3]?'Rev '+r.values[3]:''].filter(Boolean).join(' · ');$('fields').innerHTML=C.headers.map((h,i)=>'<label>'+esc(h.replace(/^MTK /,''))+(i===4?'<select name="c4"><option value="">미지정</option>'+['HVM document','Other Document'].map(v=>'<option'+(r.values[i]===v?' selected':'')+'>'+v+'</option>').join('')+'</select>':i>=7?'<textarea name="c'+i+'">'+esc(r.values[i])+'</textarea>':'<input name="c'+i+'" value="'+esc(r.values[i])+'"'+([1,3].includes(i)?' readonly':'')+'>')+'</label>').join('');attachShortcuts();$('editSaveStatus').textContent='';$('editor').showModal();};$('close').onclick=()=>$('editor').close();$('form').onsubmit=async event=>{
 event.preventDefault();
 if(busy)return;
 const record=state.records.find(r=>r.key===editing);
 if(!record)return;
 busy=true;
 const submit=event.target.querySelector('[type="submit"]');
 const previous=record.values,form=new FormData(event.target);
 let savedLocally=false;
 $('editSaveStatus').textContent='';
 submit.disabled=true;
 record.values=C.headers.map((_,i)=>String(form.get('c'+i)||'').trim());
 $('status').textContent='수정 내용 저장 중…';
 try{
  await persist(()=>{
   savedLocally=true;
   $('editor').close();
   render();
   $('status').textContent='브라우저 저장 완료 · Firestore 저장 중…';
  });
  $('status').textContent='수정 내용을 Local / Firestore에 저장했습니다.';
 }catch(error){
  if(savedLocally)$('status').textContent='Local 저장 완료 · Firestore 저장 실패: '+error.message;
  else{
   record.values=previous;
   $('status').textContent='브라우저 저장 실패: '+error.message;
   $('editSaveStatus').textContent=$('status').textContent;
  }
 }finally{submit.disabled=false;busy=false;}
};
$('export').onclick=()=>{try{const result=CSRExport.build(bytes(state.template),state.records.filter(r=>r.source!=='ecsr'||r.customer==='MTK'),XLSX),url=URL.createObjectURL(new Blob([result],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');a.href=url;a.download='MTK CSR Gap analysis report '+C.week()+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch(e){$('status').textContent='Excel 내보내기 실패: '+e.message;}};
$('files').onchange=async e=>{for(const file of [...e.target.files].sort((a,b)=>Number(!/\.xlsx$/i.test(a.name))-Number(!/\.xlsx$/i.test(b.name))))try{await ingest(file);}catch{}e.target.value='';};for(const id of ['query','category','customer'])$(id).oninput=render;$('cloud').onclick=cloudLoad;$('sync').onclick=async()=>{if(busy)return;busy=true;try{await persist();$('status').textContent='Firestore 저장 완료';}catch(e){$('status').textContent='Local 저장 · Firestore 실패: '+e.message;}finally{busy=false;}};
$('query').value=new URLSearchParams(location.search).get('qaSpec')||'';
(async()=>{try{db=await new Promise((resolve,reject)=>{const r=indexedDB.open('qa-csr-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});state=(await local('readonly',s=>s.get('current')))||state;render();if(!state.records.length)await cloudLoad();else $('status').textContent='저장 이력을 불러왔습니다.';QAAutoMail.startMany([{group:'csr',label:'CSR Excel',ready:()=>!busy,importer:ingest},{group:'csrmail',label:'DCC Release',ready:()=>!busy,importer:ingest}],{label:'CSR 자동 가져오기'});}catch(e){$('status').textContent='초기화 실패: '+e.message;}})();
