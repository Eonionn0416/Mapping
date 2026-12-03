export const sandiskCustomer=value=>String(value).toUpperCase()==='SAN2'?'SAN':String(value).toUpperCase();
export const sandiskLot=value=>String(value??'').trim().toUpperCase().replace(/^U(?=\d+$)/,'');
export function mergeSandiskRows(rows,processAliases={}){
 const processOf=row=>{
  let process=String(row.process).trim().toUpperCase();
  if(row.customer==='SAN2')process=process.replace(/2$/,'');
  const normalized=process.replaceAll('/','');
  return processAliases[normalized]||process;
 };
 const key=row=>JSON.stringify([sandiskLot(row.lot),processOf(row)]);
 const primary=new Set(rows.filter(r=>r.customer==='SAN').map(key));
 return rows.filter(row=>row.customer!=='SAN2'||!primary.has(key(row))).map(row=>['SAN','SAN2'].includes(row.customer)?{...row,sourceCustomer:row.customer,customer:'SAN',process:processOf(row)}:row);
}
