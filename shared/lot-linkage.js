const params=new URLSearchParams(location.search);
if(!params.has('qaImportWorker'))mount();

function mount(){
 const root=document.querySelector('main')||document.body;
 const home=root.querySelector('.qa-home-button');
 const toolbar=document.createElement('div');
 toolbar.className='qa-lot-toolbar';
 if(home)home.after(toolbar);
 else if(root.querySelector('h1'))root.querySelector('h1').after(toolbar);
 else root.prepend(toolbar);
 const button=(parent,label)=>{const element=parent.appendChild(document.createElement('button'));element.type='button';element.textContent=label;return element;};
 const launcher=button(toolbar,'Lot 이력 연결');
 const styles=document.createElement('link');
 styles.rel='stylesheet';
 styles.href=new URL('lot-linkage.css?v=20261231',import.meta.url);
 document.head.append(styles);
 const dialog=document.body.appendChild(document.createElement('dialog'));
 dialog.className='qa-lot-dialog';
 dialog.setAttribute('aria-labelledby','qa-lot-link-title');
 dialog.innerHTML='<header><h2 id="qa-lot-link-title">Lot 이력 연결</h2></header><form><label>Lot <input name="qaLot" required></label><button>조회</button></form><p role="status"></p><div class="qa-lot-results"></div>';
 button(dialog.querySelector('header'),'닫기').onclick=()=>dialog.close();
 const form=dialog.querySelector('form'),input=form.elements.qaLot,status=dialog.querySelector('[role=status]'),results=dialog.querySelector('.qa-lot-results');
 let current=params.get('qaLot')||'',data,loading,turn=0;
 const lotControl=element=>element instanceof HTMLElement&&element.matches('input:not([type]),input[type=search],input[type=text],textarea,select')&&
  /(?:\blot\b|lot(?:query|search|no|id|filter)|historylot|原批号)/i.test([element.id,element.name,element.placeholder,element.getAttribute('aria-label'),
   element.previousElementSibling?.matches('label')?element.previousElementSibling.textContent:'',
   ...Array.from(element.labels||[],label=>label.textContent)].join(' '));
 function open(lot){
  input.value=lot||'';
  if(!dialog.open)dialog.showModal();
  if(input.value)void preview();
  else {turn++;status.textContent='';results.replaceChildren();input.focus();}
 }
 launcher.onclick=()=>open(current||[...root.querySelectorAll('input,textarea,select')].find(e=>lotControl(e)&&e.value&&e.getClientRects().length&&e.value!=='ALL')?.value);
 root.addEventListener('input',event=>{if(lotControl(event.target))current=event.target.value.trim();});
 root.addEventListener('focusin',event=>{
  const field=event.target;
  if(!lotControl(field)||field.nextElementSibling?.classList.contains('qa-lot-field-action'))return;
  const action=button(field.parentElement,'Lot 이력 연결');
  action.className='qa-lot-field-action';
  field.after(action);
  action.onclick=()=>open(field.value.trim());
 });
 root.addEventListener('submit',event=>{
  const field=[...event.target.elements].find(lotControl);
  if(field)current=field.value.trim();
 },true);
 root.addEventListener('click',event=>{
  const cell=event.target.closest?.('td');
  if(!cell||event.target.closest('button,a,input,select'))return;
  const table=cell.closest('table');
  const heading=table?.tHead?.rows[0]?.cells[cell.cellIndex]?.textContent.trim()||'';
  if(!/^(?:(?:assy |ft |sck |wafer |FA 대상 )?lot(?:[ #]*(?:no\.?|id)|\s*\/\s*wafer run)?|原批号)$/i.test(heading))return;
  current=cell.textContent.trim();
  root.querySelector('.qa-lot-cell-action')?.remove();
  if(!current||current==='—')return;
  const lot=current;
  const action=button(cell,'이력 연결');
  action.className='qa-lot-cell-action';
  action.onclick=e=>{e.stopPropagation();open(lot);};
 });
 form.onsubmit=event=>{event.preventDefault();current=input.value.trim();void preview();};
 async function preview(){
  const lots=input.value.split(/[,;\n]+/).map(lot=>lot.trim()).filter(Boolean);
  const ticket=++turn;
  results.replaceChildren();
  if(!lots.length){status.textContent='Lot을 입력하세요.';return;}
  status.textContent='QA 이력을 확인하는 중…';
  try{
   if(!globalThis.QACatalog)await import('./catalog-core.js?v=20261217-bump');
   const {collect,related,link}=await import('./search-sources.js?v=20261231-linkage');
   if(!data||Date.now()-data.time>120000){
    loading||=collect(message=>{if(dialog.open&&ticket===turn)status.textContent=message;})
     .then(result=>data={...result,time:Date.now()}).finally(()=>{loading=null;});
    await loading;
   }
   if(ticket!==turn||!dialog.open)return;
   const matches=new Map(lots.flatMap(lot=>related(data.rows,{lot,exactLot:true})).map(row=>[row.source+'|'+row.id,row]));
   const groups=new Map();
   for(const row of matches.values()){
    if(!groups.has(row.source))groups.set(row.source,[]);
    groups.get(row.source).push(row);
   }
   status.textContent=groups.size?groups.size+'개 시스템 · '+matches.size+'건':'연결된 Lot 이력을 찾지 못했습니다.';
   const failed=data.states.filter(state=>state.count===null);
   if(failed.length)status.textContent+=' · 조회 확인 필요 '+failed.length+'개';
   for(const [name,rows] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
    const section=results.appendChild(document.createElement('details'));
    section.open=true;
    section.appendChild(document.createElement('summary')).textContent=name+' · '+rows.length+'건';
    const list=section.appendChild(document.createElement('ul'));
    for(const row of rows.sort((a,b)=>b.date.localeCompare(a.date))){
     const item=list.appendChild(document.createElement('li'));
     item.appendChild(document.createElement('strong')).textContent=[row.date,row.customer,row.status].filter(Boolean).join(' · ');
     item.appendChild(document.createElement('p')).textContent=[row.lots.join(', '),row.devices.join(', '),row.summary].filter(Boolean).join(' · ');
     const anchor=item.appendChild(document.createElement('a'));
     anchor.href=new URL(link(row),new URL('../apps/integrated-search/',import.meta.url));
     anchor.target='_blank';
     anchor.rel='noopener';
     anchor.textContent='원본 페이지 열기';
    }
   }
  }catch(error){if(ticket===turn)status.textContent='Lot 이력을 불러오지 못했습니다 · '+error.message;}
 }
}
