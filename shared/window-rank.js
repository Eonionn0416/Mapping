import * as C from './equipment-core.js?v=120';
const eventTime=value=>Date.parse(String(value??'').replace(/\//g,'-').replace(' ','T'));
function add(map,key,value){
 if(!map.has(key))map.set(key,[]);
 map.get(key).push(value);
}
function familyKey(row){
 return JSON.stringify([row.customer, row.process, C.baseLot(row.lot)]);
}

// Only combine records when both endpoints agree within the CSV's one-second resolution.
function operationFamilies(rows){
 const families=new Map();
 for(const row of rows)add(families,familyKey(row),{row,start:eventTime(row.start),end:eventTime(row.end)});
 const groups=[];
 for(const entries of families.values()){
  entries.sort((a,b)=>a.start-b.start || a.end-b.end || a.row.lot.localeCompare(b.row.lot));
  const runs=[];
  for(const {row,start,end} of entries){
   let match;
   if(Number.isFinite(start)&&Number.isFinite(end)){
    for(let i=runs.length-1;i>=0;i--){
     const run=runs[i];
     if(start-run.firstStart>1000)break;
     if(Math.max(run.lastEnd,end)-Math.min(run.firstEnd,end)<=1000){match=run;break;}
    }
   }
   if(!match){
    match={firstStart:start,firstEnd:end,lastEnd:end,rows:[]};
    runs.push(match);
   }
   match.rows.push(row);
   match.firstEnd=Math.min(match.firstEnd,end);
   match.lastEnd=Math.max(match.lastEnd,end);
  }
  for(const run of runs){
   const parent=run.rows.find(r=>C.norm(r.lot)===C.baseLot(r.lot));
   run.hours=parent?.hours??C.describe(run.rows.map(r=>r.hours)).mean;
  }
  groups.push(runs);
 }
 return groups;
}
// Merge centered sums of squares without subtracting two nearly equal variances.
function mergeStats(left,right){
 if(!left.n)return right;
 if(!right.n)return left;
 const n=left.n+right.n,delta=right.mean-left.mean;
 return {n,mean:left.mean+delta*(right.n/n),ss:left.ss+right.ss+delta**2*(left.n/n)*right.n};
}
export function rankLots(rows,direction){
 const families=operationFamilies(rows),empty={n:0,mean:0,ss:0};
 const summaries=families.map(runs=>runs.reduce((stats,run)=>mergeStats(stats,{n:1,mean:run.hours,ss:0}),empty));
 const prefix=[empty];
 for(const stats of summaries)prefix.push(mergeStats(prefix.at(-1),stats));
 const tests=prefix.at(-1).n,results=[];
 let suffix=empty;
 for(let i=families.length-1;i>=0;i--){
  const peers=mergeStats(prefix[i],suffix);
  suffix=mergeStats(summaries[i],suffix);
  for(const run of families[i]){
   let p=null;
   if(peers.n>=2&&peers.ss>0){
    const df=peers.n-1;
    const t=(run.hours-peers.mean)/Math.sqrt(peers.ss/df*(1+1/peers.n));
    const tail=C.beta(df/(df+t*t),df/2,.5)/2;
    const raw=direction==='both'?2*tail:(direction==='low'?t<=0:t>=0)?tail:1-tail;
    p=Math.min(1,tests*raw);
   }
   for(const row of run.rows)results.push({row,peerMean:peers.n?peers.mean:null,p});
  }
 }
 return results.sort((a,b)=>b.row.hours-a.row.hours);
}
