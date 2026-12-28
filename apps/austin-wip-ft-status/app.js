'use strict';
const C=AustinCore,$=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=v=>v==null?'—':typeof v==='number'?v.toLocaleString('en-US',{maximumFractionDigits:2}):String(v);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let exportYield=null;
const weekTypes=new Set(['bank','test','assy','bumpBank','bump']);
const panelQueries={};let flexibleRange=null;
function panelQuery(){return panelQueries[type]||(panelQueries[type]={device:'',lot:''});}
function periodDays(){const a=$('from').value,b=$('to').value;if(!a||!b||a>b)return [];return Array.from({length:Math.floor((new Date(b)-new Date(a))/86400000)+1},(_,i)=>C.addDays(a,i));}
function fixedPeriod(){const fixed=weekTypes.has(type);$('from').readOnly=false;$('periodHint').hidden=true;$('year').textContent=fixed?'최근 1주':type==='top7'?'최근 6주':type.endsWith('Yield')?'최근 8주':'최근 1년';}
function panelSearch(includeLot=false){const q=panelQuery();return `<div class="panel-search"><label>Device 검색<input id="panelDevice" type="search" placeholder="전체 Device · 일부 검색" value="${esc(q.device)}"></label>${includeLot?`<label>Lot 검색<input id="panelLot" type="search" placeholder="전체 Lot · 일부 검색" value="${esc(q.lot)}"></label>`:''}<button id="panelReset" type="button">검색 초기화</button></div>`;}
function matchesPanel(r){const q=panelQuery();return matches(r)&&(!q.device||C.norm(r.device).includes(C.norm(q.device)))&&(!q.lot||C.norm(r.lot+' '+(r.mark||'')).includes(C.norm(q.lot)));}

let snapshots=[],pending=[],type='bumpYield',db,shown=[],columns=[],detailLots=[],page=0,busy=false;
const colors=['#1397e5','#03c7df','#8a18c5','#d72baf','#f33dbd','#e49528','#4aaf79','#647bd1','#ae6762','#7c9b51'];
function table(cols,rows){return '<div class="table-wrap"><table><thead><tr>'+cols.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td class="'+(typeof v==='number'?'num':'')+'">'+esc(fmt(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
function metric(data){$('metrics').innerHTML=data.map(([label,v])=>`<div class="metric">${esc(label)}<strong>${esc(fmt(v))}</strong></div>`).join('');}
function chart(labels,series,{stack=false,line=null,lineLabel='',percent=false,fit=false,unit='',fitWidth=1200,height=290,interactive=false,fan=false,barNotes=null}={}){
 if(!labels.length)return '<div class="empty">이 기간의 데이터가 없습니다.</div>';
 const W=fit?fitWidth:Math.max(700,labels.length*64),H=height,L=76,R=line?72:24,T=38,B=62,pw=W-L-R,ph=H-T-B,slot=pw/labels.length;
 const max=Math.max(1,...labels.map((_,i)=>stack?series.reduce((n,s)=>n+(s.values[i]||0),0):Math.max(0,...series.map(s=>s.values[i]||0))))*1.2,lmax=percent?100:Math.max(1,...(line||[]).filter(v=>v!=null))*1.15;
 const occupied=[],textWidth=t=>[...String(t)].reduce((n,c)=>n+(c.charCodeAt(0)>255?11:6.5),0);
 function caption(text,x,y,fill,{inside=null,rotate=false,candidates=[0,-18,-36,-54,18,36]}={}){
  const w=rotate?13:textWidth(text)+4,h=rotate?textWidth(text)+4:13;if(!inside)x=Math.max(L+2+w/2,Math.min(W-R-2-w/2,x));
  for(const dy of candidates){const cy=y+dy,box={x:x-w/2,y:cy-h/2,w,h};
   if(box.x<L+2||box.x+w>W-R-2||box.y<5||box.y+h>H-B-2)continue;
   if(inside&&(box.x<inside.x+1||box.x+w>inside.x+inside.w-1||box.y<inside.y+2||box.y+h>inside.y+inside.h-2))continue;
   if(occupied.some(q=>box.x<q.x+q.w+3&&box.x+w+3>q.x&&box.y<q.y+q.h+3&&box.y+h+3>q.y))continue;
   occupied.push(box);return `<text class="chart-value" style="paint-order:stroke;stroke:${inside?'none':'white'};stroke-width:3px;stroke-linejoin:round" data-box="${box.x},${box.y},${w},${h}" x="${x}" y="${cy}" dominant-baseline="central" text-anchor="middle" fill="${fill}" font-size="11"${rotate?` transform="rotate(-90 ${x} ${cy})"`:''}>${esc(text)}</text>`;
  }return '';
 }
 let svg=`<svg role="img" aria-label="${esc(series.map(s=>s.name).join(', '))}" style="${fit?'width:100%;height:auto;max-height:none;min-width:0':'min-width:'+W+'px'}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="white"/>`;
 for(let i=0;i<=4;i++){const y=T+ph-i*ph/4;svg+=`<path d="M${L} ${y}H${W-R}" stroke="#e1e9f0"/><text x="${L-8}" y="${y+4}" text-anchor="end" fill="#74869a" font-size="11">${esc(fmt(Math.round(max*i/4)))}</text>`;if(line)svg+=`<text x="${W-R+8}" y="${y+4}" fill="#64798e" font-size="11">${esc(fmt(lmax*i/4))}${percent?'%':''}</text>`;}
 const bars=[];
 labels.forEach((label,i)=>{let base=0;series.forEach((s,j)=>{const val=s.values[i]||0,bw=slot*.72/(stack?1:Math.max(1,series.length)),x=L+i*slot+slot*.14+(stack?0:j*bw),h=val/max*ph,y=T+ph-h-base;bars.push({label,i,j,val,x,y,w:Math.max(1,bw-2),h,s});if(stack)base+=h;});});
 // Reserve in-bar wafer captions before placing quantity labels.
 const notes=new Map();if(barNotes)for(const b of bars){const note=barNotes[b.i];if(!note||!b.val)continue;const rotate=textWidth(note)+6>b.w;notes.set(b,caption(note,b.x+b.w/2,b.y+b.h*.58,'#fff',{inside:b,rotate,candidates:[0]}));}
 const lineCaptions=new Map();if(line){line.forEach((v,i)=>{if(v==null)return;const x=L+i*slot+slot/2,y=T+ph-v/lmax*ph;occupied.push({x:x-5,y:y-5,w:10,h:10});});if(labels.length<=20)line.forEach((v,i)=>{if(v==null)return;const x=L+i*slot+slot/2,y=T+ph-v/lmax*ph;lineCaptions.set(i,caption(fmt(v)+(percent?'%':''),x,y-15,'#176d7e',{candidates:[0,-15,32,47]}));});}
 for(const b of bars){const {i,j,label,val,x,y,w,h,s}=b,kind=interactive?'wip-bar':fan?'fan-mark':'';
  if(kind)svg+=`<g class="${kind}" role="button" tabindex="0" ${interactive?`data-wip-date="${esc(label)}" data-wip-kind="${['input','out','current'][j]}" aria-pressed="false"`:`data-fan-index="${i}" data-fan-series="${j}"`} aria-label="${esc(label+' '+s.name+' '+fmt(val)+(barNotes?.[i]?' · '+barNotes[i]:''))}">`;
  svg+=`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${colors[j%colors.length]}"><title>${esc(label+' · '+s.name+': '+fmt(val)+(unit?' '+unit:'')+(barNotes?.[i]?' · Wafer '+barNotes[i]:''))}</title></rect>`+(notes.get(b)||'');
  if(val&&labels.length<=20)svg+=stack?caption(fmt(val),x+w/2,y+h/2,'white',{inside:b,candidates:[0]}):caption(fmt(val),x+w/2,y-9,'#46637a');
  if(kind)svg+='</g>';
 }
 const tickStep=Math.max(1,Math.ceil(68/slot));labels.forEach((label,i)=>{if(i%tickStep&&i!==labels.length-1)return;if(i===labels.length-1&&i%tickStep&&(i%tickStep)<tickStep/2)return;svg+=`<text x="${L+i*slot+slot/2}" y="${H-B+19}" text-anchor="middle" fill="#64798e" font-size="11">${esc(fit?String(label).replace(/^20\d{2}-/,''):label)}</text>`;});
 if(line){let path='',gap=true;line.forEach((v,i)=>{if(v==null){gap=true;return;}const x=L+i*slot+slot/2,y=T+ph-v/lmax*ph;path+=(gap?'M':'L')+x+' '+y+' ';gap=false;});svg+=`<path d="${path}" stroke="#13b8ca" stroke-width="2" fill="none" pointer-events="none"/>`;
  line.forEach((v,i)=>{if(v==null)return;const x=L+i*slot+slot/2,y=T+ph-v/lmax*ph;if(fan)svg+=`<g class="fan-mark" role="button" tabindex="0" data-fan-index="${i}" data-fan-series="-1">`;svg+=`<circle cx="${x}" cy="${y}" r="3.5" fill="#13b8ca"><title>${esc(labels[i]+' · '+lineLabel+': '+fmt(v)+(percent?'%':''))}</title></circle>`;svg+=lineCaptions.get(i)||'';if(fan)svg+='</g>';});
 }
 if(unit)svg+=`<text x="${L}" y="14" fill="#64798e" font-size="11">${esc(unit)}</text>`;
 return '<div class="chart">'+svg+'</svg></div><div class="legend">'+series.map((s,i)=>`<span><i class="swatch" style="background:${colors[i%colors.length]}"></i>${esc(s.name)}</span>`).join('')+(line?`<span><i class="swatch" style="background:#13b8ca"></i>${esc(lineLabel)} (우측)</span>`:'')+'</div>';
}

function inRange(d){return d&&d>=$('from').value&&d<=$('to').value;}
function matches(r){const q=C.norm($('search').value);return (!$('device').value||r.device===$('device').value)&&(!q||C.norm(r.lot+' '+(r.mark||'')).includes(q));}
function byDay(events,fields){const m=new Map();for(const e of events){if(!inRange(e.date))continue;const g=m.get(e.date)||{date:e.date};for(const f of fields)g[f]=(g[f]||0)+(e[f]||0);m.set(e.date,g);}return [...m.values()].sort((a,b)=>a.date.localeCompare(b.date));}
function paged(){const n=Math.ceil(shown.length/100);page=Math.max(0,Math.min(page,n-1));return `<div id="resultTable">${table(columns,shown.slice(page*100,(page+1)*100))}</div><div class="pager"><button id="prev" ${page===0?'disabled':''}>이전</button><span>${shown.length? page+1:0} / ${n} · ${shown.length.toLocaleString()} rows</span><button id="next" ${page>=n-1?'disabled':''}>다음</button></div>`;}
function wire(){
 for(const [id,key] of [['panelDevice','device'],['panelLot','lot']])if($(id))$(id).oninput=()=>{const input=$(id),start=input.selectionStart,end=input.selectionEnd;panelQuery()[key]=input.value;page=0;render();$(id)?.focus();if(start!=null)$(id)?.setSelectionRange(start,end);};
 if($('panelReset'))$('panelReset').onclick=()=>{panelQueries[type]={device:'',lot:''};$('device').value='';$('search').value='';page=0;render();};
 if($('historyLotQuery'))$('historyLotQuery').oninput=()=>{const q=C.norm($('historyLotQuery').value),hits=detailLots.map((l,i)=>({l,i})).filter(({l})=>q&&C.norm(l.lot)===q);$('historyLotResults').innerHTML=hits.map(({l,i})=>`<button data-lot="${i}">${esc(l.lot+' · '+(l.mark||l.device))}</button>`).join('')||(q?'일치하는 Lot이 없습니다.':'Lot 번호를 입력하세요.');document.querySelectorAll('[data-lot]').forEach(b=>b.onclick=()=>showDetail(Number(b.dataset.lot)));};if($('prev'))$('prev').onclick=()=>{page--;render();if($('chipRaw'))$('chipRaw').open=true;if($('wipRaw'))$('wipRaw').open=true;};if($('next'))$('next').onclick=()=>{page++;render();if($('chipRaw'))$('chipRaw').open=true;if($('wipRaw'))$('wipRaw').open=true;};document.querySelectorAll('[data-lot]').forEach(b=>b.onclick=()=>showDetail(Number(b.dataset.lot)));}
function renderBank(){const data=C.bank(snapshots,type,$('to').value),lots=data.lots.filter(matchesPanel),ids=new Set(lots.map(l=>l.id)),events=data.events.filter(e=>ids.has(e.id)&&inRange(e.date));const sum=f=>events.reduce((s,e)=>s+(e[f]||0),0),qty=f=>lots.reduce((s,l)=>s+l[f],0);
 metric([['현재 Wafer Qty',qty('wafer')],['기간 입고 Wafer',sum('waferIn')],['기간 불출 Wafer',sum('waferOut')],['현재 Die Qty',qty('die')],['현재 Lot',lots.filter(l=>l.active).length]]);
 $('note').textContent=`최신 보고일 ${data.latest||'없음'} · 최초 업로드는 기초재고입니다. 입고·불출은 보고서 간 변화이며, 누락 Lot은 다음 보고일에 불출 처리합니다. Lead time은 DATE RECEIVED 기준입니다.`;
 const daily=new Map(byDay(events,['waferIn','waferOut']).map(d=>[d.date,d]));const trend=periodDays().map(date=>{const snapshot=data.snapshots.filter(s=>s.date<=date).at(-1);return {date,waferIn:0,waferOut:0,...daily.get(date),current:snapshot?snapshot.rows.filter(matchesPanel).reduce((n,r)=>n+r.wafer,0):null};});
 const bankRows=AustinFanout.bank(lots,events,$('to').value),bankHeaders=['Device','Customer Lot','Date','Receive date','Lead time (days)','Status','Wafer Qty','Die Qty'];
 const formatBank=rr=>rr.map(r=>[r.device,r.lot,r.date,r.received,r.lead,r.status,r.wafer,r.die]);columns=bankHeaders;shown=formatBank(bankRows);
 $('content').innerHTML=`<div class="split"><section class="panel"><h2>Wafer 입고 · 불출 · 현재 재고</h2>${panelSearch()}${chart(trend.map(g=>g.date),[{name:'입고',values:trend.map(g=>g.waferIn)},{name:'불출',values:trend.map(g=>g.waferOut)},{name:'현재',values:trend.map(g=>g.current)}],{fit:true,fitWidth:700,height:400,fan:true})}</section><section class="panel"><h2>Lot 입고 · 불출 · 현재 재고</h2><button id="bankAll">전체 보기</button><div id="bankDetail">${table(bankHeaders,shown)}</div></section></div>`;
 const bankKey=mark=>[trend[+mark.dataset.fanIndex].date,['입고','불출','현재'][+mark.dataset.fanSeries]];
 const selection=AustinSelection.connect($('content'),$('bankDetail'),bankHeaders,()=>bankRows,formatBank,
  (mark,row)=>{const [date,status]=bankKey(mark);return date===row.date&&status===row.status;},
  mark=>{
   const [date,status]=bankKey(mark);
   if(status!=='현재'||date===$('to').value)return [];
   const snapshot=data.snapshots.filter(item=>item.date<=date).at(-1);
   return (snapshot?.rows||[]).filter(matchesPanel).filter(r=>r.wafer||r.die).map(l=>({
    device:l.device,lot:l.lot,date,received:l.received,lead:AustinFanout.days(l.received,date),status,wafer:l.wafer,die:l.die
   }));
  });
 $('bankAll').onclick=selection.clear;

}
function renderWip(){const data=C.wip(snapshots,type,$('to').value),lots=data.lots.filter(matchesPanel).filter(l=>l.active||l.lastSeen>=$('from').value||l.exitDate>=$('from').value);detailLots=lots;const input=lots.filter(l=>inRange(l.inDate)),ids=new Set(lots.map(l=>l.id)),out=data.events.filter(e=>ids.has(e.id)&&inRange(e.date));
 metric([['현재 WIP Qty',lots.reduce((s,l)=>s+l.qty,0)],['기간 투입'+(type==='assy'?'':' (관측 추정)'),input.reduce((s,l)=>s+l.input,0)],['기간 WIP 이탈',out.reduce((s,e)=>s+e.qty,0)],['현재 Lot',lots.filter(l=>l.active).length],['Lead time >3개월',lots.filter(l=>l.active&&C.over3(l.inDate,today())).length]]);
 $('note').textContent=`최신 보고일 ${data.latest||'없음'} · OUTPUT DATE는 Plan Out date입니다. 보고서에서 사라지거나 FGS로 이동한 수량만 WIP 이탈로 반영합니다. ${type==='assy'?'FGS는 현재 WIP에서 제외합니다.':'투입량은 최대 관측 QTY 추정치입니다. Reject DPPM = REJECT QTY / 추정 투입 Qty × 1,000,000.'} 공정 누적은 증가분을 보존하며 공정 사이 미관측 이동은 복원하지 않습니다.`;
 columns=['Device','Wafer Lot',type==='test'?'SCK Marking Batch':'MARKING (RUN NO)','현재 공정','현재공정 Qty','현재 QTY','투입 Qty'+(type==='assy'?'':' (추정)'),'In date','Plan Out date','WIP 이탈일',type==='test'?'Reject DPPM (추정)':'Rej Qty','Comment',...data.processes.map(p=>p+' 누적')];
 shown=lots.map(l=>{const active=Object.entries(l.process).filter(([,q])=>q>0);return [l.device,l.lot,l.mark,active.map(([p])=>p).join(' / ')|| (l.active?'공정 미표시':'WIP 이탈'),active.map(([p,q])=>p+': '+fmt(q)).join(' / '),l.qty,l.input,l.inDate,l.outDate,l.exitDate,type==='test'?(l.input&&l.reject!=null?l.reject/l.input*1e6:null):l.reject,l.active&&C.over3(l.inDate,today())?'Lead Time over 3month':'',...data.processes.map(p=>l.cumulative[p]||0)];});
 const formatWipRows=records=>records.map(r=>{const stages=Object.entries(r.process).filter(([,qty])=>qty>0),status=r.status==='이탈'&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)?`${Number(r.date.slice(5,7))}/${Number(r.date.slice(8,10))} 이탈`:r.status;return [r.device,status,r.lot,r.mark,r.date,r.received,r.lead,r.status==='현재 WIP'?(stages.map(([p])=>p).join(' / ')||'공정 미표시'):'—',stages.map(([p,q])=>p+': '+fmt(q)).join(' / ')||'—',r.qty];});
 const unified=formatWipRows(AustinWipSummary.rows(lots,input,out,$('to').value));
 const daily=new Map(byDay([...input.map(l=>({date:l.inDate,input:l.input})),...out.map(e=>({date:e.date,out:e.qty}))],['input','out']).map(d=>[d.date,d]));
 const trend=periodDays().map(date=>({date,input:0,out:0,...daily.get(date),current:lots.reduce((n,l)=>n+(l.history.filter(h=>h.date<=date).at(-1)?.qty||0),0)}));

 $('content').innerHTML=`<div class="split wip-split"><section class="panel"><h2>WIP 투입 · 이탈 · 현재 재고</h2>${panelSearch(true)}${chart(trend.map(d=>d.date),[{name:'투입'+(type==='assy'?'':' (추정)'),values:trend.map(d=>d.input)},{name:'WIP 이탈',values:trend.map(d=>d.out)},{name:'현재 WIP',values:trend.map(d=>d.current)}],{fit:true,fitWidth:700,height:400,interactive:true})}</section><section class="panel wip-data-panel wip-unified-panel"><h2>Lot별 공정 / Qty · 투입·이탈 이력</h2><div class="wip-selection-tools"><select id="wipStatusFilter" aria-label="WIP Status"><option value="">전체 상태</option><option>투입</option><option>이탈</option><option>현재 WIP</option></select><button id="wipSelectionReset" type="button">선택 해제</button><span id="wipSelectionInfo">Ctrl+클릭 / 드래그로 다중 선택 · Esc로 해제</span></div><div id="wipUnifiedRows" class="wip-unified-table">${unified.length?table(['Device','Status','Lot','Marking / Run','날짜','Receive date','Lead time (days)','현재 공정','공정별 Qty','Qty'],unified):'<p class="empty">현재 조건에 맞는 WIP 및 투입·이탈 이력이 없습니다.</p>'}</div></section></div><details id="wipRaw" class="panel"><summary>Lot 현재 상태와 공정 누적 상세 표</summary>${paged()}</details><section class="panel"><details id="lotHistory"><summary>Lot별 상세 이력 검색</summary><label>Lot 번호<input id="historyLotQuery" type="search" placeholder="정확한 Lot 번호 입력"></label><div id="historyLotResults" class="legend">Lot 번호를 입력하세요.</div></details></section>`;

 const headers=['Device','Status','Lot','Marking / Run','날짜','Receive date','Lead time (days)','현재 공정','공정별 Qty','Qty'];
 const dates=()=>AustinWipSummary.rows(lots,input,out,$('to').value);
 const kindFor={'투입':'input','이탈':'out','현재 WIP':'current'};
 const filter=rows=>rows.filter(row=>!$('wipStatusFilter').value||row.status===$('wipStatusFilter').value);
 const selection=AustinSelection.connect($('content'),$('wipUnifiedRows'),headers,()=>filter(dates()),formatWipRows,
  (mark,row)=>mark.dataset.wipDate===row.date&&mark.dataset.wipKind===kindFor[row.status],
  mark=>mark.dataset.wipKind==='current'&&mark.dataset.wipDate!==$('to').value
   ?filter(AustinWipSummary.selectedRows(lots,input,out,[{date:mark.dataset.wipDate,kind:'current'}],$('to').value)):[]
 );
 $('wipStatusFilter').onchange=()=>{selection.clear();selection.refresh();};
 $('wipSelectionReset').onclick=selection.clear;
}
function showDetail(i){const l=detailLots[i];$('detailTitle').textContent=l.device+' / '+l.lot+' / '+l.mark;const p=Object.keys(l.cumulative);$('detailBody').innerHTML=table(['공정','최대 관측 Qty','관측 증가 누적'],p.map(k=>[k,l.peaks[k],l.cumulative[k]]))+table(['보고일/시각','잔량',type==='test'?'Reject DPPM (추정)':'Reject Qty','Plan Out date',...p],l.history.map(h=>[h.stamp,h.qty,type==='test'?(l.input&&h.reject!=null?h.reject/l.input*1e6:null):h.reject,h.outDate,...p.map(k=>h.process[k]||0)]));$('detail').showModal();}
function renderChip(){const s=C.latest(snapshots,'chip',$('to').value),rows=(s?.rows||[]).filter(matches);metric([['Bad Chip Qty',rows.reduce((n,r)=>n+r.qty,0)],['Bin 900 Qty',rows.filter(r=>r.bin==='900').reduce((n,r)=>n+r.qty,0)],['Device',new Set(rows.map(r=>r.device)).size],['기준 보고일',s?.date||'—']]);$('note').textContent='최신 Chip Bank 재고 기준입니다. 일별 잔량을 합산하지 않습니다. Bin 900은 Device별 별도 차트에 표시합니다.';
 const chipJobs=[];let html='';for(const dev of [...new Set(rows.map(r=>r.device))].sort()){const rr=rows.filter(r=>r.device===dev),m=new Map();for(const r of rr)m.set(r.bin,(m.get(r.bin)||0)+r.qty);const b=[...m].filter(([k])=>k!=='900').sort((a,b)=>b[1]-a[1]);let run=0,total=b.reduce((s,x)=>s+x[1],0);const cum=b.map(x=>(run+=x[1])/total*100);const id=chipJobs.push({rows:rr,bins:b.map(x=>x[0])})-1;html+=`<section class="device-panel" data-chip-panel="${id}"><h2>${esc(dev)}</h2><div class="chip-chart-pair"><div><h3>Bad Chip Bin Pareto</h3>${chart(b.map(x=>'Bin '+x[0]),[{name:'Bad Chip Qty',values:b.map(x=>x[1])}],{line:cum,lineLabel:'누적',percent:true,fit:true,fitWidth:700,fan:true})}</div><div data-bin-900><h3>Bin 900</h3>${chart(['Bin 900'],[{name:dev+' · Qty',values:[m.get('900')||0]}],{fit:true,fitWidth:700,fan:true})}</div></div><div class="chip-linked-rows"></div></section>`;}
 columns=['Device','Wafer Lot','Marking','Bin No','Qty'];shown=rows.map(r=>[r.device,r.lot,r.mark,r.bin,r.qty]);
 $('content').innerHTML=html||'<div class="panel empty">Chip Bank 데이터가 없습니다.</div>';
 $('content').querySelectorAll('[data-chip-panel]').forEach(panel=>{
  const job=chipJobs[+panel.dataset.chipPanel];
  AustinSelection.connect(panel,panel.querySelector('.chip-linked-rows'),columns,()=>job.rows,
   records=>records.map(r=>[r.device,r.lot,r.mark,r.bin,r.qty]),
   (mark,row)=>row.bin===(mark.closest('[data-bin-900]')?'900':job.bins[+mark.dataset.fanIndex]));
 });
}
function renderYield(){const rows=C.yieldRows(snapshots,type,'9999-12-31').filter(matches).filter(r=>inRange(r.date)),all=C.aggregate(rows,type,'daily'),total=all.reduce((a,r)=>({input:a.input+r.input,output:a.output+r.output,reject:a.reject+r.reject,y:a.y+r.weightedYield}),{input:0,output:0,reject:0,y:0});metric([['투입 Qty',total.input],['Out Qty'+(type==='bumpYield'?' (Gross − Bump defects)':''),total.output],['Yield',total.input?fmt(total.y/total.input*100)+'%':'—'],['DPPM',total.input?total.reject/total.input*1e6:null],['Lot/Wafer 기록',rows.length]]);
 const isFT=type==='ftYield',mode=$('mode').value;$('mode').options[0].textContent='WW';$('top').disabled=mode==='weekly';$('note').textContent=isFT?'Test in date 기준 ISO WW · Test In / Out Qty 및 가중 Yield · 같은 Lot/Test program 재첨부는 최신 값으로 갱신합니다.':'목요일~수요일 Close Date 집계 · 다음 화요일 발표 · WW는 집계 종료 수요일의 ISO 주차 · 일간 Top 5 / Top 10 / All, 주간은 Top 5 · Bump Yield는 Gross Die 가중 평균, DPPM은 Bump defects 기준입니다.';
 const fanJobs=[],resets=[];let html='<div class="yield-sheet-toolbar"><button id="yieldSheetReset">전체 보기</button></div>';columns=['Device',mode==='weekly'?'WW':'Date','기간 시작','기간 종료','발표일','In Qty','Out Qty','Yield (%)','DPPM','Defect Qty'];shown=[];
 const panels=[...new Set(rows.map(r=>r.device))].sort().map(device=>({title:device,rows:rows.filter(r=>r.device===device)}));
 if(rows.length && !isFT) panels.unshift({title:'전체 Device 합산',rows});
 for(const panel of panels){
 const {title:dev,rows:deviceRows}=panel;
 let groups=C.aggregate(deviceRows,type,mode);
 if(mode==='weekly'){
   const first=C.week($('from').value,!isFT);
   const last=C.week($('to').value,!isFT);
   const byWeek=new Map(groups.map(g=>[g.label,g]));
   const slots=[];
   for(let end=first.end;end<=last.end;end=C.addDays(end,7)){
     const wi=C.week(end,!isFT);
     slots.push(byWeek.get(wi.label)||{...wi,input:0,output:0,reject:0,yield:null,dppm:null,defects:{},count:0});
   }
   groups=slots;
 }
 const names=new Map();for(const g of groups)for(const [n,q]of Object.entries(g.defects))names.set(n,(names.get(n)||0)+q);const limit=mode==='weekly'?5:Number($('top').value),def=[...names].filter(([,q])=>q>0).sort((a,b)=>b[1]-a[1]).slice(0,limit||undefined);
 const fanId=fanJobs.length;
 fanJobs.push({dev,groups,def,rows:deviceRows});
 const wafer=type==='bumpYield'?groups.map(g=>{const rr=deviceRows.filter(r=>(mode==='weekly'?C.week(r.date,true).label:r.date)===g.label);if(!rr.length)return null;const counts=AustinFanout.yieldLots(rr,type).map(l=>l.waferCount);return counts.some(n=>n==null)?null:counts.reduce((n,v)=>n+v,0);}):null;
 const labels=groups.map(g=>g.label);
 html+=`<section class="device-panel yield-dashboard" data-yield-fan="${fanId}"><h2>${esc(dev)}</h2><div class="yield-chart-row"><div class="yield-chart-main" data-chart-kind="yield"><h3>${isFT?'FT Test In / Out & Yield':type==='assyYield'?'Assembly In / Out & Yield':'Bump Die In / Out & Yield'}</h3>${chart(labels,[{name:'In Qty',values:groups.map(g=>g.input)},{name:'Out Qty',values:groups.map(g=>g.output)}],{line:groups.map(g=>g.yield),lineLabel:'Yield',percent:true,fit:true,fitWidth:700,height:330,fan:true,barNotes:wafer?.map(n=>n==null?'':fmt(n)+'장')})}`;
 html+='</div><div class="yield-chart-defects" data-chart-kind="defect"><h3>Defect PPM'+(def.length?' · Top '+def.length:'')+'</h3>';
 html+=chart(labels,def.length?def.map(([n])=>({name:n,values:groups.map(g=>g.input>0?(g.defects[n]||0)/g.input*1e6:null)})):[{name:'전체 Defect PPM',values:groups.map(g=>g.dppm)}],{stack:true,line:groups.map(g=>g.dppm),lineLabel:'전체 PPM',fit:true,fitWidth:700,height:330,unit:'PPM',fan:true});
 html+='</div></div><div class="yield-lot-section"><div class="yield-lot-toolbar"><h2>Lot 상세</h2></div><div class="yield-lots"></div></div></section>';

 }
 exportYield=C.yieldExport(rows,type,mode);columns=exportYield.headers;shown=exportYield.summary;
 $('content').innerHTML=html||'<div class="panel empty">선택한 기간의 수율 기록이 없습니다. 데이터가 있는 보고서를 첨부하세요.</div>';
 document.querySelectorAll('[data-yield-fan]').forEach(panel=>{
  const job=fanJobs[+panel.dataset.yieldFan];
  const periodOf=r=>mode==='weekly'?C.week(r.date,!isFT).label:r.date;
  const byPeriod=new Map();
  for(const row of job.rows){
   const period=periodOf(row);
   if(!byPeriod.has(period))byPeriod.set(period,[]);
   byPeriod.get(period).push(row);
  }
  const records=job.groups.flatMap(group=>AustinFanout.yieldLots(byPeriod.get(group.label)||[],type)
   .map(row=>({...row,period:group.label})));
  const headers=['Device','Lot','Marking','Date',...(type==='bumpYield'?['Wafer 장수']:[]),'In Qty','Out Qty','Defect mode / Qty','Yield %','PPM'];
  const format=rr=>rr.map(r=>[r.device,r.lot,r.mark,r.date,...(type==='bumpYield'?[r.waferCount]:[]),r.input,r.output,
   Object.entries(r.defects).filter(([,qty])=>qty>0).map(([defect,qty])=>defect+': '+fmt(qty)).join(' / ')||'—',r.yield,r.ppm]);
  const selection=AustinSelection.connect(panel,panel.querySelector('.yield-lots'),headers,()=>records,format,(mark,row)=>{
   const defect=mark.closest('[data-chart-kind]').dataset.chartKind==='defect'?job.def[+mark.dataset.fanSeries]?.[0]:null;
   return job.groups[+mark.dataset.fanIndex].label===row.period&&(!defect||row.defects[defect]>0);
  });
  resets.push(selection.clear);
 });
 $('yieldSheetReset').onclick=()=>resets.forEach(f=>f());

}
function mergeDay(value,fallback){
 const m=String(value).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
 if(m)return (m[3].length===2?'20':'')+m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0');
 return /^\d{4}-\d{2}-\d{2}/.test(String(value))?String(value).slice(0,10):fallback;
}
function renderFtMerge(){
 const groups=new Map(),daily=new Map();
 for(const report of snapshots.filter(s=>s.type==='ftMerge')){
  const headers=report.headers.map(C.norm);
  const [timeCol,orderCol,qtyCol,originalMarkCol,programCol,binCol,devCol]=
   ['时间','工单号','数量','原Marking','测试程序','BIN','DEV'].map(label=>headers.indexOf(C.norm(label)));
  for(const row of report.rows.filter(matches)){
   const cells=row.cells;
   const date=mergeDay(cells[timeCol],report.date),order=String(cells[orderCol]??'').trim();
   if(!order||!inRange(date))continue;
   const key=JSON.stringify([date,order]);
   if(!groups.has(key))groups.set(key,{date,order,qty:0,details:[]});
   const item=groups.get(key);
   const qty=Number(String(cells[qtyCol]??'').replace(/,/g,''))||0;
   item.qty+=qty;
   item.details.push([cells[devCol]||row.device,row.lot,cells[originalMarkCol],row.mark,cells[programCol],cells[binCol],qty]);
   if(!daily.has(date))daily.set(date,new Set());
   if(row.lot)daily.get(date).add(row.lot);
  }
 }
 columns=['Merge date','工单号','Merge Qty','Dev','Lot','Original Marking','Merge Marking','FT PGM','Bin','Lot Qty'];
 const ordered=[...groups.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.order.localeCompare(b.order));
 shown=ordered.flatMap(group=>group.details.map((detail,index)=>[group.date,group.order,index===0?group.qty:null,...detail]));
 const dates=[...daily.keys()].sort();
 metric([['날짜별 작업지시',ordered.length],['Merge Qty',ordered.reduce((sum,group)=>sum+group.qty,0)]]);
 $('note').textContent='Merge Qty는 작업지시 그룹의 첫 행에 표시됩니다. Lot Count는 날짜별 원본 Lot의 중복을 제외합니다. Ctrl+클릭 / 드래그로 다중 선택 · Esc로 해제';
 $('content').innerHTML='<div class="split ft-merge-split"><section class="panel"><h2>일별 Merge Lot Count</h2>'+chart(dates,[{name:'Lot Count',values:dates.map(d=>daily.get(d).size)}],{fit:true,fitWidth:650,fan:true})+'</section><section class="panel"><h2>날짜 · 工单号별 Merge 상세</h2><div id="ftMergeRows"></div></section></div>';
 const rows=shown;
 const matchesMark=(mark,row)=>dates[Number(mark.dataset.fanIndex)]===row[0];
 AustinSelection.connect($('content'),$('ftMergeRows'),columns,selected=>selected.size?rows.filter(row=>[...selected].some(mark=>matchesMark(mark,row))):rows,records=>records,matchesMark);
}
function renderFtOut(){
 const unique=new Map();
 for(const report of snapshots.filter(s=>s.type==='ftOut').sort((a,b)=>a.id.localeCompare(b.id))){
  const occurrences=new Map();
  for(const row of report.rows){
   const subLot=row.cells[report.headers.indexOf('Sub Lot')],program=row.cells[report.headers.indexOf('Test Program')];
   const key=JSON.stringify([row.date,row.po,row.device,row.lot,subLot,row.mark,program,row.bin]);
   const n=(occurrences.get(key)||0)+1;
   occurrences.set(key,n);
   unique.set(key+'|'+n,{...row,subLot,program});
  }
 }
 const rows=[...unique.values()].filter(r=>inRange(r.date)&&matches(r)).sort((a,b)=>a.date.localeCompare(b.date)||a.bin.localeCompare(b.bin,undefined,{numeric:true}));
 columns=['FT Out date','PO No','BIN','Good Chip Qty','Device','Lot','Sub Lot','Marking','Test Program'];
 const format=records=>records.map(r=>[r.date,r.po,r.bin,r.good,r.device,r.lot,r.subLot,r.mark,r.program]);
 shown=format(rows);
 metric([['PO',new Set(rows.map(r=>r.po).filter(Boolean)).size],['Good Chip Qty',rows.reduce((sum,r)=>sum+r.good,0)]]);
 $('note').textContent='원본 Date 기준 · PO별 BIN 수량 · Ctrl+클릭 / 드래그로 다중 선택 · Esc로 해제';
 const panels=[...new Set(rows.map(r=>r.po))].sort().map(po=>{
  const detail=rows.filter(r=>r.po===po),dates=[...new Set(detail.map(r=>r.date))],bins=[...new Set(detail.map(r=>r.bin))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  const totals=new Map();
  for(const row of detail){const key=row.date+'|'+row.bin;totals.set(key,(totals.get(key)||0)+row.good);}
  return {po,detail,dates,bins,series:bins.map(bin=>({name:'BIN '+bin,values:dates.map(date=>totals.get(date+'|'+bin)||0)}))};
 });
 $('content').innerHTML=panels.map(({po,dates,series})=>'<div class="split ft-out-panel"><section class="panel"><h2>'+(po?'PO '+esc(po):'PO 미기재')+'</h2>'+chart(dates,series,{stack:true,fan:true,unit:'Good Chip Qty'})+'</section><section class="panel"><h2>FT Out 상세</h2><div class="ft-out-rows"></div></section></div>').join('')||'<p>조회 기간에 FT Out 데이터가 없습니다.</p>';
 $('content').querySelectorAll('.ft-out-panel').forEach((panel,i)=>{
  const {dates,bins,detail}=panels[i];
  const matchesMark=(mark,row)=>dates[Number(mark.dataset.fanIndex)]===row.date&&bins[Number(mark.dataset.fanSeries)]===row.bin;
  AustinSelection.connect(panel,panel.querySelector('.ft-out-rows'),columns,selected=>selected.size?detail.filter(row=>[...selected].some(mark=>matchesMark(mark,row))):detail,format,matchesMark);
 });
}
function render(){AustinSelection.reset();exportYield=null;fixedPeriod();if(!$('from').value||!$('to').value)return;if($('from').value>$('to').value){$('status').textContent='From은 To보다 늦을 수 없습니다.';return;}const prior=$('device').value,devices=[...new Set(snapshots.filter(s=>(type==='lotOverview'||s.type===type)).flatMap(s=>s.rows.map(r=>r.device)))].sort();$('device').innerHTML='<option value="">All devices</option>'+devices.map(d=>`<option value="${esc(d)}">${esc(d)}</option>`).join('');$('device').value=devices.includes(prior)?prior:'';
 $('lookupLot').hidden=type!=='lotOverview';$('overviewDeviceLabel').hidden=type!=='lotOverview';const y=type.endsWith('Yield');$('modeLabel').hidden=!y;$('topLabel').hidden=!y||type==='ftYield';if(type==='lotOverview')renderLotOverview();else if(type==='bank'||type==='bumpBank')renderBank();else if(['test','assy','bump'].includes(type))renderWip();else if(type==='chip')renderChip();else if(type==='top7')renderTop7();else if(type==='ftMerge')renderFtMerge();else if(type==='ftOut')renderFtOut();else renderYield();$('historyCount').textContent=`${snapshots.length}개 시트 스냅샷 · ${snapshots.reduce((s,x)=>s+x.rows.length,0).toLocaleString()}개 원본 기록`;$('uploads').innerHTML=table(['파일','시트','보고 시각','행'],snapshots.map(s=>[s.file,s.sheet,s.stamp,s.rows.length]));wire();}
async function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('AustinWipFtStatus',1);r.onupgradeneeded=()=>r.result.createObjectStore('snapshots',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function load(){return new Promise((resolve,reject)=>{const t=db.transaction('snapshots'),r=t.objectStore('snapshots').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
const sharedAustin=new Set(['bumpBank','bump','bumpYield','ftYield','top7','ftMerge','ftOut']);
async function save(items){
 const {publish}=await import('../../shared/report-history.js');
 for(const item of items.filter(s=>sharedAustin.has(s.type)))await publish('qaAustinSnapshots',item.id,item);
 return saveLocal(items);
}
async function saveLocal(items){return new Promise((resolve,reject)=>{const t=db.transaction('snapshots','readwrite');for(const item of items)t.objectStore('snapshots').put(item);t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('저장 취소'));});}
async function importFiles(files){if(busy)return;busy=true;pending=[];$('preview').hidden=true;try{for(const file of files){const w=XLSX.read(await file.arrayBuffer(),{type:'array'});pending.push(...C.parseWorkbook(w,XLSX,file.name));}if(!pending.length)return;const replacements=pending.filter(s=>snapshots.some(x=>x.id===s.id)).length;$('preview').innerHTML='<h2>업로드 확인</h2>'+table(['파일','시트','보고 시각','행'],pending.map(s=>[s.file,s.sheet,s.stamp,s.rows.length]))+`<p>기존 보고 시각 ${replacements}개는 교체됩니다. 헤더만 있는 WIP/Bank 시트는 재고 0으로 처리됩니다. 전체 재고 보고서인지 확인하세요.</p><button id="save" class="primary">이력 저장</button> <button id="cancel">취소</button>`;$('preview').hidden=false;$('save').onclick=commit;$('cancel').onclick=()=>{pending=[];$('preview').hidden=true;};$('status').textContent='보고서 형식 확인 완료. 이력 저장을 누르면 반영됩니다.';}catch(e){pending=[];$('status').textContent='가져오기 실패: '+e.message;}finally{busy=false;$('files').value='';}}
async function commit(){if(busy||!pending.length)return;busy=true;$('save').disabled=true;try{await save(pending);snapshots=C.merge(snapshots,pending);pending=[];$('preview').hidden=true;$('status').textContent='저장 완료. 보고 시각 순서로 이력을 다시 계산했습니다.';render();}catch(e){$('status').textContent='저장 실패: '+e.message;$('save').disabled=false;}finally{busy=false;}}
function download(name,text,mime){const u=URL.createObjectURL(new Blob([text],{type:mime})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
$('files').onchange=e=>importFiles(e.target.files);document.querySelector('.upload').ondragover=e=>e.preventDefault();document.querySelector('.upload').ondrop=e=>{e.preventDefault();importFiles(e.dataTransfer.files);};$('tabs').onclick=e=>{const b=e.target.closest('[data-type]');if(!b)return;type=b.dataset.type;const end=today(),start=new Date(end+'T00:00:00Z');start.setUTCFullYear(start.getUTCFullYear()-1);$('to').value=end;$('from').value=weekTypes.has(type)?C.addDays(end,-6):type==='top7'?C.addDays(end,-41):type.endsWith('Yield')?C.addDays(C.week(end,type!=='ftYield').end,-55):C.iso(start);page=0;$('device').value='';document.querySelectorAll('[data-type]').forEach(x=>x.classList.toggle('active',x===b));render();};for(const id of ['device','from','to','search','mode','top'])$(id).oninput=()=>{if(type==='lotOverview'&&id==='search')return;page=0;render();};
function year(){const to=today(),d=new Date(to+'T00:00:00Z');d.setUTCFullYear(d.getUTCFullYear()-1);if(!flexibleRange||!weekTypes.has(type))flexibleRange={from:C.iso(d),to};$('to').value=to;$('from').value=weekTypes.has(type)?C.addDays(to,-6):type==='top7'?C.addDays(to,-41):type.endsWith('Yield')?C.addDays(C.week(to,type!=='ftYield').end,-55):C.iso(d);page=0;render();}$('year').onclick=year;$('close').onclick=()=>$('detail').close();
$('backup').onclick=()=>download('Austin-WIP-FT-history-'+today()+'.json',JSON.stringify({version:1,snapshots},null,2),'application/json');
$('restore').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;const d=JSON.parse(await f.text());if(d.version!==1||!Array.isArray(d.snapshots)||d.snapshots.some(s=>!s.id||!s.type||!/^\d{4}-\d{2}-\d{2}\d{2}$/.test(s.stamp)||!Array.isArray(s.rows)||s.rows.some(r=>!r.id||!r.device||!r.lot)))throw Error('올바른 Austin 이력 백업이 아닙니다.');const incoming=d.snapshots.filter(s=>!snapshots.some(x=>x.id===s.id));await save(incoming);snapshots=C.merge(snapshots,incoming);render();$('status').textContent=`백업 복원 완료: ${incoming.length}개 추가. 같은 보고 시각의 기존 데이터는 유지했습니다.`;}catch(err){$('status').textContent='복원 실패: '+err.message;}finally{e.target.value='';}};
$('csv').onclick=()=>{const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';download(type+'-'+today()+'.csv','\ufeff'+[columns,...shown].map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');};
$('to').value=today();$('from').value=C.addDays($('to').value,-6);
(async()=>{try{db=await openDB();snapshots=await load();
 let cloudError='';
 try{
  const {history,publish}=await import('../../shared/report-history.js');
  const remote=await history('qaAustinSnapshots'),keys=new Set(remote.map(s=>s.id));
  for(const item of snapshots.filter(s=>sharedAustin.has(s.type)&&!keys.has(s.id)))await publish('qaAustinSnapshots',item.id,item,true);
  await saveLocal(remote);snapshots=C.merge(snapshots,remote);
 }catch(error){cloudError=' · Firestore 조회/저장 실패: '+error.message;}
 if(!snapshots.length&&globalThis.AustinInitialData?.length){await save(globalThis.AustinInitialData);snapshots=C.merge([],globalThis.AustinInitialData);$('status').textContent='제공하신 8개 보고서를 초기 이력으로 저장했습니다. 다음 보고서를 첨부해 업데이트하세요.';}else $('status').textContent='저장 이력을 불러왔습니다. Excel 보고서를 첨부해 업데이트하세요.';$('status').textContent+=cloudError;year();}catch(e){$('status').textContent='브라우저 저장소를 열 수 없습니다: '+e.message;$('files').disabled=true;}})();

const importAustinAuto=async file=>{busy=true;try{const w=XLSX.read(await file.arrayBuffer(),{type:'array'}),items=C.parseWorkbook(w,XLSX,file.name);if(!items.length)throw Error('보고서 데이터 없음: '+file.name);await save(items);snapshots=C.merge(snapshots,items);render();}finally{busy=false;}};
QAAutoMail.startMany([{group:'mclist',label:'장비 이력',ready:()=>!!db&&!busy&&!pending.length,importer:async file=>{const eq=await import('../../shared/equipment-store.js?v=118');await eq.ingest(file);if(type==='lotOverview')render();}},{group:'austin',label:'WIP / Yield',ready:()=>!!db&&!busy&&!pending.length,importer:importAustinAuto},{group:'austintop7',label:'Top 7',ready:()=>!!db&&!busy&&!pending.length,importer:importAustinAuto}],{label:'Austin 자동 가져오기'});


$('excel').onclick=()=>{const w=XLSX.utils.book_new(),add=(n,h,r)=>{const s=XLSX.utils.aoa_to_sheet([h,...r]);XLSX.utils.book_append_sheet(w,s,n);};add('Summary',columns,shown);if(exportYield){add('Lot Detail',exportYield.lotHeaders,exportYield.lots);add('Defect Detail',exportYield.defectHeaders,exportYield.detail);}XLSX.writeFile(w,type+'-'+today()+'.xlsx');};

$('lookupLot').onclick=()=>{lotOverviewQuery=$('search').value.trim();overviewDeviceQuery=$('overviewDevice').value.trim();render();};$('search').addEventListener('keydown',e=>{if(type==='lotOverview'&&e.key==='Enter'){e.preventDefault();$('lookupLot').click();}});

$('overviewDevice').addEventListener('keydown',e=>{if(e.key==='Enter')$('lookupLot').click();});



