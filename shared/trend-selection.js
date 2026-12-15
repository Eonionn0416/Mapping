const style=document.createElement('style');
style.textContent='table tr[data-pick]{cursor:pointer}table tr[data-pick]:hover,table tr[data-pick].picked{outline:2px solid #193f60;outline-offset:-2px}table tr[data-pick].picked{background:#e5f1fc;font-weight:700}';
document.head.append(style);
function update(set,items,item,anchor,event){
 const multi=event.ctrlKey||event.metaKey,was=set.has(item);
 if(!multi)set.clear();
 if(event.shiftKey&&items.includes(anchor)){
  const a=items.indexOf(anchor),b=items.indexOf(item);
  items.slice(Math.min(a,b),Math.max(a,b)+1).forEach(x=>set.add(x));
 }else if(was)set.delete(item);else set.add(item);
}
export function pickTable(table,{onSelect,ctrlWheel=false}={}){
 const rows=[...table.rows].filter(r=>r.querySelector('td')),selected=new Set();
 table.tabIndex=0;let anchor;
 function paint(notify=true){for(const r of rows){r.classList.toggle('picked',selected.has(r));r.setAttribute('aria-selected',selected.has(r))}if(notify)onSelect?.(rows.flatMap((r,i)=>selected.has(r)?[i]:[]));}
 rows.forEach(r=>{r.dataset.pick='';r.onclick=e=>{update(selected,rows,r,anchor,e);if(!e.shiftKey)anchor=r;table.focus({preventScroll:true});paint()}});
 table.onkeydown=e=>{if(e.key==='Escape'){selected.clear();anchor=null}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){rows.forEach(r=>selected.add(r))}else return;e.preventDefault();e.stopPropagation();paint()};
 if(ctrlWheel)table.parentElement.addEventListener('wheel',e=>{
  if(!e.ctrlKey)return;
  e.preventDefault();
  rows.forEach(r=>selected.add(r));
  table.focus({preventScroll:true});
  paint();
 },{passive:false});
 return {
  clear(){selected.clear();anchor=null;paint()},
  selectWhere(matches){
   selected.clear();anchor=null;
   rows.forEach((row,index)=>{if(matches(index))selected.add(row)});
   paint(false);
  }
 };
}
export function pickChart(chart,show,{dragSelection=false,hitTest,isSelectable=()=>true,replaceLinkedOnClick=false}={}){
 const selected=new Set();let anchor,drag,suppressClick=false,linked=false;
 const order=chart.data.datasets.flatMap((d,j)=>d.data.flatMap((v,i)=>v!=null&&(v!==0||d.type==='line')&&isSelectable(i,j)?[i+':'+j]:[])).sort((a,b)=>parseInt(a)-parseInt(b));
 const canvas=chart.canvas;canvas.tabIndex=0;
 function markBounds(mark){
  const {x,y,base=x,width,height}=mark;
  if(width==null)return {left:x,top:y,right:x,bottom:y};
  if(chart.options.indexAxis==='y')return {left:Math.min(base,x),top:y-height/2,right:Math.max(base,x),bottom:y+height/2};
  return {left:x-width/2,top:Math.min(mark.base,y),right:x+width/2,bottom:Math.max(mark.base,y)};
 }
 for(const d of chart.data.datasets){d.hoverBorderWidth=3;d.hoverBorderColor='#163d5c'}
 const plugin={id:'selectedMarks',afterDatasetsDraw(c){const ctx=c.ctx;ctx.save();ctx.strokeStyle='#163d5c';ctx.lineWidth=3;
 for(const key of selected){const [i,j]=key.split(':').map(Number),p=c.getDatasetMeta(j).data[i];if(!p)continue;
 if(p.width!=null){const {left,top,right,bottom}=markBounds(p);ctx.strokeRect(left,top,right-left,bottom-top);}else{ctx.beginPath();ctx.arc(p.x,p.y,6,0,2*Math.PI);ctx.stroke()}}
 if(drag?.moved){
  const box=dragBox();
  ctx.fillStyle='#1267ae25';ctx.strokeStyle='#1267ae';ctx.lineWidth=1;
  ctx.fillRect(box.x,box.y,box.width,box.height);ctx.strokeRect(box.x,box.y,box.width,box.height);
 }
 ctx.restore()}};
 chart.config._config.plugins ||= [];
 chart.config.plugins.push(plugin);
 function paint(event){linked=false;show([...selected].map(s=>s.split(':').map(Number)),event);chart.draw()}
 chart.options.onClick=(e,h)=>{if(suppressClick)return;const hit=hitTest?hitTest(chart,e):h[0];if(!hit||!isSelectable(hit.index,hit.datasetIndex))return;const key=hit.index+':'+hit.datasetIndex,event=e.native||e;if(linked&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey)selected.clear();update(selected,order,key,anchor,event);if(!event.shiftKey)anchor=key;canvas.focus({preventScroll:true});paint(event)};
 canvas.onkeydown=e=>{if(e.key==='Escape'){selected.clear();anchor=null}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){order.forEach(k=>selected.add(k))}else return;e.preventDefault();e.stopPropagation();paint(e)};
 function dragBox(){
  const [x0,y0]=drag.start,[x1,y1]=drag.end;
  return {x:Math.min(x0,x1),y:Math.min(y0,y1),width:Math.abs(x1-x0),height:Math.abs(y1-y0)};
 }
 if(dragSelection){
  function position(e){
   const rect=canvas.getBoundingClientRect(),area=chart.chartArea;
   return [
    Math.max(area.left,Math.min(area.right,(e.clientX-rect.left)*chart.width/rect.width)),
    Math.max(area.top,Math.min(area.bottom,(e.clientY-rect.top)*chart.height/rect.height))
   ];
  }
  canvas.onpointerdown=e=>{
   suppressClick=false;
   if(e.button!==0||!(e.ctrlKey||e.metaKey))return;
   drag={start:position(e),end:position(e),id:e.pointerId,moved:false};
   canvas.setPointerCapture(e.pointerId);
   canvas.focus({preventScroll:true});
  };
  canvas.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   drag.end=position(e);
   drag.moved ||= Math.hypot(drag.end[0]-drag.start[0],drag.end[1]-drag.start[1])>4;
   if(drag.moved)chart.draw();
  };
  canvas.onpointerup=e=>{
   if(drag?.id!==e.pointerId)return;
   if(!drag.moved){drag=null;return;}
   const box=dragBox();
   for(const key of order){
    const [i,j]=key.split(':').map(Number);
    const p=chart.getDatasetMeta(j).data[i];
    if(!chart.isDatasetVisible(j)||!p||p.skip||!Number.isFinite(p.x)||!Number.isFinite(p.y))continue;
    const {left,top,right,bottom}=markBounds(p);
    if(right>=box.x&&left<=box.x+box.width&&bottom>=box.y&&top<=box.y+box.height)selected.add(key);
   }
   drag=null;suppressClick=true;paint(e);
   setTimeout(()=>{suppressClick=false},0);
  };
  canvas.onpointercancel=()=>{drag=null;chart.draw()};
 }
 chart.update('none');
 return {
  selectWhere(matches){
   selected.clear();anchor=null;
   for(const key of order){
    const [i,j]=key.split(':').map(Number);
    if(matches(i,j))selected.add(key);
   }
   linked=replaceLinkedOnClick&&selected.size>0;
   chart.draw();
  }
 };
}
