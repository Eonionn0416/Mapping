export function selectPoint(selected, order, key, anchor, event) {
  const multi=event.ctrlKey||event.metaKey,was=selected.has(key);
  if(!multi)selected.clear();
  if(event.shiftKey&&order.includes(anchor)){
    const a=order.indexOf(anchor),b=order.indexOf(key);
    order.slice(Math.min(a,b),Math.max(a,b)+1).forEach(i=>selected.add(i));
  }else if(multi&&was)selected.delete(key);
  else selected.add(key);
}

export function linkDurationSelection(section, plot, table, tablePoints) {
  const {canvas,points,positions}=plot,ctx=canvas.getContext('2d');
  const original=ctx.getImageData(0,0,canvas.width,canvas.height);
  const rows=[...table.tBodies[0].rows];
  const tableOrder=tablePoints.map(p=>points.indexOf(p));
  const chartOrder=points.map((_,i)=>i),selected=new Set();
  let anchor,drag,suppressClick=false;
  canvas.tabIndex=0;table.tabIndex=0;table.setAttribute('aria-multiselectable','true');
  canvas.style.touchAction='none';canvas.style.cursor='crosshair';
  const help=document.createElement('p');help.textContent='Ctrl+클릭: 개별 선택 · Ctrl+차트 드래그: 영역 추가 · Shift+클릭: 범위 선택 · Ctrl+A: 전체 선택 · Esc: 선택 해제';
  const output=document.createElement('output');output.setAttribute('aria-live','polite');section.append(help,output);
  function paint(){
    ctx.putImageData(original,0,0);
    ctx.save();ctx.strokeStyle='#9b6400';ctx.fillStyle='#ffdf0066';ctx.lineWidth=3;
    for(const key of selected){const p=positions[key];ctx.beginPath();ctx.arc(p.x,p.y,8,0,Math.PI*2);ctx.fill();ctx.stroke();}
    if(drag?.moved){const box=bounds();ctx.fillStyle='#1267ae22';ctx.strokeStyle='#1267ae';ctx.lineWidth=1;ctx.fillRect(box.x,box.y,box.w,box.h);ctx.strokeRect(box.x,box.y,box.w,box.h);}
    ctx.restore();
    rows.forEach((row,i)=>{const active=selected.has(tableOrder[i]);row.setAttribute('aria-selected',String(active));row.style.background=active?'#fff2a6':'';row.style.outline=active?'2px solid #ad7900':'';row.style.outlineOffset='-2px';});
    output.textContent=selected.size?'선택 '+selected.size+'건':'';
  }
  const position=e=>{const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};};
  const bounds=()=>({x:Math.min(drag.start.x,drag.end.x),y:Math.min(drag.start.y,drag.end.y),w:Math.abs(drag.start.x-drag.end.x),h:Math.abs(drag.start.y-drag.end.y)});
  function pick(key,order,event){selectPoint(selected,order,key,anchor,event);if(!event.shiftKey)anchor=key;paint();}
  rows.forEach((row,i)=>{
    row.style.cursor='pointer';row.tabIndex=0;
    row.onclick=e=>{pick(tableOrder[i],tableOrder,e);table.focus({preventScroll:true});};
  });
  section.addEventListener('keydown',e=>{
    if(e.key==='Escape'){selected.clear();anchor=undefined;drag=undefined;suppressClick=true;}
    else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){tableOrder.forEach(i=>selected.add(i));}
    else return;
    e.preventDefault();e.stopPropagation();paint();
  });
  canvas.onclick=e=>{
    if(suppressClick){suppressClick=false;return;}
    canvas.focus({preventScroll:true});const p=position(e),r=canvas.getBoundingClientRect();
    const hits=positions.map((q,i)=>({i,d:Math.hypot((q.x-p.x)*r.width/canvas.width,(q.y-p.y)*r.height/canvas.height)})).filter(q=>q.d<=10).sort((a,b)=>a.d-b.d);
    if(hits.length){pick(hits[0].i,chartOrder,e);rows[tableOrder.indexOf(hits[0].i)]?.scrollIntoView({block:'nearest',inline:'nearest'});}
  };
  canvas.onpointerdown=e=>{
    suppressClick=false;
    if(e.button!==0||!(e.ctrlKey||e.metaKey))return;
    e.preventDefault();canvas.focus({preventScroll:true});
    drag={id:e.pointerId,start:position(e),end:position(e),moved:false};canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    drag.end=position(e);drag.moved ||= Math.hypot(drag.end.x-drag.start.x,drag.end.y-drag.start.y)>4;paint();
  };
  canvas.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    drag.end=position(e);
    if(drag.moved){const b=bounds();positions.forEach((p,i)=>{if(p.x>=b.x&&p.x<=b.x+b.w&&p.y>=b.y&&p.y<=b.y+b.h)selected.add(i);});suppressClick=true;}
    drag=undefined;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);paint();
  };
  canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=undefined;paint();};
  paint();
}
