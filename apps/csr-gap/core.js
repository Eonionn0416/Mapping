(function(g){
const headers=['Received Date','MTK SPEC#','MTK SPEC Title','Rev. No','HVM document / Remain','Revised Owner','Review Owner','Change summary','Review result','Gap','CP 적용','Internal Document'];
const text=v=>String(v??'').trim(),rev=v=>/^\d+$/.test(text(v))?String(Number(v)):text(v).toUpperCase(),key=(s,r)=>text(s).toUpperCase()+'|'+rev(r),category=v=>/^remain$/i.test(text(v))?'Other Document':text(v);
function date(v,X){if(typeof v==='number'){const d=X.SSF.parse_date_code(v);return d?`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`:'';}let m=text(v).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);if(m)return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;m=text(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:text(v);}
function workbook(bytes,X){const w=X.read(bytes,{type:'array',cellDates:false}),sheet=w.SheetNames.find(n=>{const a=X.utils.sheet_to_json(w.Sheets[n],{header:1,defval:''});return a.some(r=>r.includes('MTK SPEC#')&&r.includes('Rev. No'));});if(!sheet)throw Error('MTK SPEC# / Rev. No 헤더가 없습니다.');const s=w.Sheets[sheet],range=X.utils.decode_range(s['!ref']),a=X.utils.sheet_to_json(s,{header:1,defval:'',range:0,raw:true}),hi=a.findIndex(r=>r.includes('MTK SPEC#')&&r.includes('Rev. No')),cols=headers.map(h=>a[hi].indexOf(h));if(cols.some(c=>c<0))throw Error('CSR 양식의 12개 열을 확인하세요.');let records=[];for(let i=hi+1;i<a.length;i++){const values=cols.map(c=>a[i]?.[c]??'');if(!text(values[1]))continue;values[0]=date(values[0],X);values[4]=category(values[4]);records.push({key:key(values[1],values[3]),values:values.map(text),sourceRow:i+1,rawCategory:text(a[i]?.[cols[4]])});}return {sheet,headerRow:hi+1,cols,records,lastRow:Math.max(hi+1,...records.map(r=>r.sourceRow))};}
function pendingReview(message){
 const request=text(message.subject).match(/^eCSR\s+\[(SCK-CSR-\d+)\]\s*-\s*Pending Parties Review Notification$/i)?.[1]?.toUpperCase();
 if(!request||text(message.sender).toLowerCase()!=='notesadmin@jcetglobal.com')return null;
 const fields=new Map(String(message.body||'').split(/\r?\n/).flatMap(line=>{
  const m=line.match(/^\s*-\s*([^:]+):\s*(.*)$/);
  return m?[[text(m[1]).toLowerCase(),text(m[2])]]:[];
 }));
 const customerName=fields.get('customer')||'';
 const customer=customerName.match(/\[([A-Z0-9]+)\]\s*$/i)?.[1]?.toUpperCase()||customerName;
 const received=new Date(message.receivedAt||'');
 const values=Array(headers.length).fill('');
 if(Number.isFinite(received.getTime()))values[0]=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(received);
 values[1]=fields.get('spec#')||'';
 values[2]=fields.get('spec title')||'';
 values[3]=fields.get('spec rev')||'';
 return [{key:'eCSR|'+request,source:'ecsr',request,customer,customerName,values,
  specType:fields.get('spec type')||'',fastTrack:fields.get('fast track')||'',csrCategory:fields.get('csr category')||''}];
}
function mail(message){const review=pendingReview(message);if(review)return review.map(r=>({...r,receivedAt:text(message.receivedAt)}));if(text(message.sender).toLowerCase()!=='mol_dcc_noreply@mediatek.com')throw Error('지원하는 CSR 메일 발신자가 아닙니다.');if(!/\[MediaTek Online\]\s*\[DCC\]\s*Notification of Document Release/i.test(message.subject))throw Error('MTK DCC Release 메일이 아닙니다.');const body=String(message.body||'').replace(/<https?:\/\/[^>]+>/g,''),rx=/(\d{4}-\d{2}-\d{2})\s+(?:\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?\s*)?([A-Z0-9][A-Z0-9_-]*)\s+([^\t\r\n]+?)\s*\(([^()]+)\)(?=\s*(?:\t|\r?\n|$))/gi,records=[];let m;while((m=rx.exec(body))){const values=Array(12).fill('');values[0]=m[1];values[1]=m[2];values[2]=(m[2]+' '+m[3]).trim();values[3]=m[4].trim();records.push({key:key(values[1],values[3]),values,source:'mail',receivedAt:text(message.receivedAt)});}if(!records.length)throw Error('메일에서 Release date / Document title (version) 행을 찾지 못했습니다.');return records;}
const gapAlertStart=Date.parse('2026-12-10T11:56:43.640+09:00');
function merge(existing,incoming,mode){const map=new Map(existing.map(r=>[r.key,r]));for(const r of incoming){const old=map.get(r.key);if(mode==='mail'&&old)continue;const timestamp=Date.parse(r.receivedAt||'');const datedAfter=/^\d{4}-\d{2}-\d{2}$/.test(r.values[0])&&r.values[0]>'2026-12-10';const trackGap=old?Boolean(old.trackGap):Number.isFinite(timestamp)?timestamp>=gapAlertStart:datedAfter;map.set(r.key,{...old,...r,trackGap,values:[...r.values]});}return [...map.values()];}
function week(now=new Date()){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now),v=k=>+p.find(x=>x.type===k).value,d=new Date(Date.UTC(v('year'),v('month')-1,v('day')));d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));const y=d.getUTCFullYear(),w=Math.ceil((((d-new Date(Date.UTC(y,0,1)))/86400000)+1)/7);return `${y}_WW${String(w).padStart(2,'0')}`;}
const api={headers,key,category,workbook,mail,merge,week};g.CSRCore=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
