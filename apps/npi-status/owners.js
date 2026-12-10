const roles=['Package Engineer','Quality','Test Engineer','Procurement','Planner'];
const storageKey='qa-npi-owners-v1';
const make=(tag,text)=>Object.assign(document.createElement(tag),text==null?{}:{textContent:text});
let dialog;

function read(){
 try{return JSON.parse(localStorage.getItem(storageKey)||'{}')||{};}
 catch{return {};}
}

export function ownerButton(customer,devices){
 const keys=devices.length?devices:[''];
 const button=make('button','Owner');
 button.type='button';
 button.className='npi-stage-button';
 button.onclick=()=>openOwners(customer,keys);
 return button;
}

function openOwners(customer,devices){
 if(!dialog){
  dialog=make('dialog');
  dialog.className='npi-stage-dialog npi-owner-dialog';
  dialog.setAttribute('aria-labelledby','npi-owner-title');
  document.body.append(dialog);
 }
 const state=read(), keys=devices.map(device=>JSON.stringify([customer,device]));
 const current=keys.map(key=>state[key]).find(Boolean)||{};
 const header=make('header'),title=make('h2','Owner · '+customer+' · '+devices.filter(Boolean).join(' / '));
 title.id='npi-owner-title';
 const close=make('button','닫기');
 close.type='button';close.className='npi-dialog-close';close.onclick=()=>dialog.close();
 header.append(title,close);
 const form=make('form'), fields=new Map();
 for(const [index,role] of roles.entries()){
  const row=make('fieldset'), legend=make('legend',role);
  const email=make('input'), nickname=make('input'), dropdown=make('div');
  email.type='email';email.autocomplete='off';email.placeholder='이메일 또는 Nickname 검색';
  email.setAttribute('aria-label',role+' 이메일 또는 Nickname 검색');
  nickname.type='text';nickname.setAttribute('aria-label',role+' Nickname');nickname.placeholder='Nickname';
  email.value=current[role]?.email||'';nickname.value=current[role]?.nickname||'';
  dropdown.className='owner-options';dropdown.id='owner-options-'+index;dropdown.hidden=true;
  email.setAttribute('aria-controls',dropdown.id);
  const contacts=[...new Map([...Object.values(state).map(item=>item[role]),...(state.directory?.[role]||[])].filter(contact=>contact?.email)
   .sort((a,b)=>(a.updated||0)-(b.updated||0)).map(contact=>[contact.email.toLowerCase(),contact])).values()];
  let custom=Boolean(nickname.value&&nickname.value!==email.value.split('@')[0]);
  const show=(query='')=>{
   const q=query.trim().toLowerCase();
   const matches=contacts.filter(contact=>[contact.email,contact.nickname].some(value=>String(value||'').toLowerCase().includes(q)));
   dropdown.replaceChildren(...matches.map(contact=>{
    const option=make('button',[contact.nickname,contact.email].filter(Boolean).join(' · '));
    option.type='button';
    option.onpointerdown=event=>event.preventDefault();
    option.onclick=()=>{
     email.value=contact.email;nickname.value=contact.nickname||contact.email.split('@')[0];
     custom=nickname.value!==email.value.split('@')[0];dropdown.hidden=true;email.focus();dropdown.hidden=true;
    };
    return option;
   }));
   dropdown.hidden=!matches.length;
  };
  email.onfocus=()=>show();
  email.onclick=()=>show();
  email.oninput=()=>{
   if(!custom)nickname.value=email.value.includes('@')?email.value.split('@')[0]:'';
   show(email.value);
  };
  email.onkeydown=event=>{
   if(event.key==='Escape'&&!dropdown.hidden){event.preventDefault();event.stopPropagation();dropdown.hidden=true;}
   if(event.key==='ArrowDown'&&!dropdown.hidden){event.preventDefault();dropdown.querySelector('button')?.focus();}
  };
  row.onfocusout=event=>{if(!row.contains(event.relatedTarget))dropdown.hidden=true;};
  nickname.oninput=()=>{custom=Boolean(nickname.value.trim());};
  const lookup=make('div');lookup.className='owner-lookup';lookup.append(email,dropdown);
  row.append(legend,lookup,nickname);
  form.append(row);
  fields.set(role,{email,nickname});
 }
 const save=make('button','저장'),status=make('p');
 save.type='submit';save.className='npi-stage-button';
 status.setAttribute('role','status');
 form.append(save,status);
 form.onsubmit=event=>{
  event.preventDefault();
  try{
   const owners={};
   for(const [role,{email,nickname}] of fields){
    const address=email.value.trim();
    if(address)owners[role]={email:address,nickname:nickname.value.trim()||address.split('@')[0],updated:Date.now()};
   }
   const next=read();
   next.directory??={};
   for(const [role,contact] of Object.entries(owners)){
    const previous=next.directory[role]||[];
    next.directory[role]=[...previous.filter(item=>item.email.toLowerCase()!==contact.email.toLowerCase()),contact];
   }
   for(const key of keys)next[key]=owners;
   localStorage.setItem(storageKey,JSON.stringify(next));
   dialog.close();
  }catch(error){status.textContent='저장 실패 · '+error.message;}
 };
 dialog.replaceChildren(header,form);
 dialog.showModal();
}
