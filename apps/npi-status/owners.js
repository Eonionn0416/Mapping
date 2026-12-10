const roles=['Package Engineer','Quality','Test Engineer','Procurement','Planner'];
const storageKey='qa-npi-owners-v1';
const make=(tag,text)=>Object.assign(document.createElement(tag),text==null?{}:{textContent:text});
let dialog;

function read(){
 try{return JSON.parse(localStorage.getItem(storageKey)||'{}')||{};}
 catch{return {};}
}
const contactsOf=value=>Array.isArray(value)?value:value?.email?[value]:[];
const ownerKey=(customer,device)=>JSON.stringify([customer,device]);
const uniqueContacts=contacts=>[...new Map(contacts.map(contact=>[contact.email.toLowerCase(),contact])).values()];

export function ownerFilter(query){
 const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 if(!terms.length)return ()=>true;
 const state=read();
 return (customer,devices)=>devices.some(device=>roles.some(role=>
  contactsOf(state[ownerKey(customer,device)]?.[role]).some(contact=>
   terms.every(term=>[contact.nickname,contact.email,role].join(' ').toLowerCase().includes(term))
  )
 ));
}

export function ownerButton(customer,devices,onSave){
 const keys=devices.length?devices:[''];
 const button=make('button','Owner');
 button.type='button';
 button.className='npi-stage-button';
 button.onclick=()=>openOwners(customer,keys,onSave);
 return button;
}

function openOwners(customer,devices,onSave){
 if(!dialog){
  dialog=make('dialog');
  dialog.className='npi-stage-dialog npi-owner-dialog';
  dialog.setAttribute('aria-labelledby','npi-owner-title');
  document.body.append(dialog);
 }
 const state=read(), keys=devices.map(device=>ownerKey(customer,device));
 const current=keys.map(key=>state[key]).find(Boolean)||{};
 const header=make('header'),title=make('h2','Owner · '+customer+' · '+devices.filter(Boolean).join(' / '));
 title.id='npi-owner-title';
 const close=make('button','닫기');
 close.type='button';close.className='npi-dialog-close';close.onclick=()=>dialog.close();
 header.append(title,close);
 const form=make('form'), fields=new Map();
 let inputIndex=0;
 for(const role of roles){
  const fieldset=make('fieldset'), legend=make('legend',role), rows=make('div');
  const group=new Set();
  fields.set(role,group);
  const contacts=uniqueContacts([...Object.values(state).flatMap(item=>contactsOf(item[role])),...(state.directory?.[role]||[])].sort((a,b)=>(a.updated||0)-(b.updated||0)));
  function addContact(contact={}){
  const row=make('div');row.className='owner-contact-row';
  const email=make('input'), nickname=make('input'), dropdown=make('div');
  email.type='email';email.autocomplete='off';email.placeholder='이메일 또는 Nickname 검색';
  email.setAttribute('aria-label',role+' 이메일 또는 Nickname 검색');
  nickname.type='text';nickname.setAttribute('aria-label',role+' Nickname');nickname.placeholder='Nickname';
  email.value=contact.email||'';nickname.value=contact.nickname||'';
  dropdown.className='owner-options';dropdown.id='owner-options-'+inputIndex++;dropdown.hidden=true;
  email.setAttribute('aria-controls',dropdown.id);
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
  const entry={email,nickname},remove=make('button','삭제');
  remove.type='button';remove.className='npi-stage-button';remove.setAttribute('aria-label',role+' 담당자 삭제');
  remove.onclick=()=>{group.delete(entry);row.remove();add.focus();};
  group.add(entry);
  row.append(lookup,nickname,remove);
  rows.append(row);
  return email;
  }
  const add=make('button','+ 담당자 추가');
  add.type='button';add.className='npi-stage-button owner-add';
  add.onclick=()=>addContact().focus();
  const initial=contactsOf(current[role]);
  for(const contact of initial.length?initial:[{}])addContact(contact);
  fieldset.append(legend,rows,add);
  form.append(fieldset);
 }
 const save=make('button','저장'),status=make('p');
 save.type='submit';save.className='npi-stage-button';
 status.setAttribute('role','status');
 form.append(save,status);
 form.onsubmit=event=>{
  event.preventDefault();
  try{
   const owners={};
   for(const [role,group] of fields){
    const contacts=[...group].flatMap(({email,nickname})=>{
     const address=email.value.trim();
     return address?[{email:address,nickname:nickname.value.trim()||address.split('@')[0],updated:Date.now()}]:[];
    });
    if(contacts.length)owners[role]=uniqueContacts(contacts);
   }
   const next=read();
   next.directory??={};
   for(const [role,contacts] of Object.entries(owners)){
    const previous=next.directory[role]||[];
    next.directory[role]=uniqueContacts([...previous,...contacts]);
   }
   for(const key of keys)next[key]=owners;
   localStorage.setItem(storageKey,JSON.stringify(next));
   dialog.close();
   onSave?.();
  }catch(error){status.textContent='저장 실패 · '+error.message;}
 };
 dialog.replaceChildren(header,form);
 dialog.showModal();
}
