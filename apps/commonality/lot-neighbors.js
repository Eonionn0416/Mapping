// Include the whole selected time span and N distinct Lots on each side.
export function lotNeighbors(rows, selected, count, timeOf) {
  const times=selected.map(timeOf).filter(Number.isFinite);
  if(!times.length)return [...selected];
  const low=Math.min(...times),high=Math.max(...times);
  const ordered=rows.filter(row=>Number.isFinite(timeOf(row))).slice().sort((a,b)=>timeOf(a)-timeOf(b)||String(a.lot).localeCompare(String(b.lot)));
  const lotKey=row=>JSON.stringify([row.customer,row.lot]);
  const chosen=new Set(selected.map(lotKey));
  const inside=ordered.filter(row=>timeOf(row)>=low&&timeOf(row)<=high);
  inside.forEach(row=>chosen.add(lotKey(row)));
  const n=Math.max(0,Math.floor(count));
  for(const side of [ordered.filter(row=>timeOf(row)<low).reverse(),ordered.filter(row=>timeOf(row)>high)]){
    const neighbors=new Set();
    for(const row of side){
      const key=lotKey(row);
      if(chosen.has(key))continue;
      if(neighbors.size>=n)break;
      neighbors.add(key);
    }
    neighbors.forEach(key=>chosen.add(key));
  }
  return ordered.filter(row=>chosen.has(lotKey(row)));
}
