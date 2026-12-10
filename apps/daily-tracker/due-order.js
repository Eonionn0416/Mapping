(function(root){
function key(value,today){const text=String(value||'').trim(),m=text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);if(!m)return [2,Infinity];const date=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]));if(date.getFullYear()!=+m[1]||date.getMonth()!=+m[2]-1||date.getDate()!=+m[3])return [2,Infinity];const t=new Date(today.getFullYear(),today.getMonth(),today.getDate());return [date<t?0:1,date.getTime()];}
function compare(a,b,today=new Date()){const x=key(a.dueDate,today),y=key(b.dueDate,today);return x[0]-y[0]||(x[1]===y[1]?0:x[1]-y[1]);}
function groups(groups,today=new Date()){return groups.map(g=>({...g,ongoing:[...g.ongoing].sort((a,b)=>compare(a,b,today)),other:[...g.other].sort((a,b)=>compare(a,b,today))})).sort((a,b)=>compare(a.ongoing[0]||a.other[0]||{},b.ongoing[0]||b.other[0]||{},today));}
function active(input,today=new Date()){const result=[];for(const priority of [0,1,2]){const part=input.map(g=>({...g,ongoing:g.ongoing.filter(r=>key(r.dueDate,today)[0]===priority),done:[]})).filter(g=>g.ongoing.length).sort((a,b)=>compare(a.ongoing[0],b.ongoing[0],today));result.push(...part);}return result;}
const seoulDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'});
const dayNames=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
function day(now=new Date()){return seoulDate.format(now);}
function badge(items,now=new Date()){
 const iso=day(now);
 const current=Date.parse(iso+'T00:00:00Z');
 let soon=false;
 for(const item of items){
  if(item.state!=='On going')continue;
  const weekday=String(item.dueDate||'').trim().toLowerCase().replace(/\.$/,'');
  const target=dayNames.findIndex(name=>weekday===name||weekday===name.slice(0,3));
  if(target>=0){
   const until=(target-new Date(current).getUTCDay()+7)%7;
   if(until>2)return 'overdue';
   soon=true;
   continue;
  }
  const [,stamp]=key(item.dueDate,now);
  if(!Number.isFinite(stamp))continue;
  const d=new Date(stamp),days=(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-current)/86400000;
  if(days<0)return 'overdue';
  if(days<=2)soon=true;
 }
 return soon?'soon':'';
}
root.DailyDueOrder={compare,groups,active,badge,day};if(typeof module!=='undefined')module.exports=root.DailyDueOrder;
})(globalThis);
