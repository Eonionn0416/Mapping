const fs=require('fs'),path=require('path'),crypto=require('crypto');
const DEFAULT_BASE='C:/System project/QA System File uploader';
const DEFAULT_REL='C:/Users/seungeon.kim/OneDrive - 江苏长电科技股份有限公司/문서/SCK/[4] Reliability Schedule';
const DEFAULT_HOLD='C:/Users/seungeon.kim/Desktop/MNT Hold list.xlsx';
const DEFAULT_DAILY='C:/Users/seungeon.kim/Desktop/Daily.xlsx';
const DEFAULT_NPI='C:/Users/seungeon.kim/OneDrive - 江苏长电科技股份有限公司/문서/SCK/[5] NPI status';
const DEFAULT_DEDICATED=path.dirname(DEFAULT_NPI);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function selectLatest(names){const chosen=new Map();for(const name of names){const m=/^Rel test plan for\s+([A-Z]+)[ _-]?(\d{2})(\d{2})\.xls[xm]$/i.exec(name);if(!m||+m[3]<1||+m[3]>53)continue;const customer=m[1].toUpperCase(),period=+m[2]*100+(+m[3]);const old=chosen.get(customer);if(!old||period>old.period||period===old.period&&name.localeCompare(old.name)>0)chosen.set(customer,{customer,period,name});}return [...chosen.values()].sort((a,b)=>a.customer.localeCompare(b.customer));}
function latestDedicated(names){
 return names.flatMap(name=>{
  const stamp=/^MTK 지정 장비 등록_(\d{6})\.xls[xm]$/i.exec(name)?.[1];
  if(!stamp)return [];
  const iso='20'+stamp.slice(0,2)+'-'+stamp.slice(2,4)+'-'+stamp.slice(4),parsed=Date.parse(iso);
  return Number.isFinite(parsed)&&new Date(parsed).toISOString().startsWith(iso)?[{name,stamp}]:[];
 }).sort((a,b)=>b.stamp.localeCompare(a.stamp)||a.name.localeCompare(b.name))[0]?.name;
}
function writeAtomic(file,bytes,tempDir=path.dirname(file)){const temp=path.join(tempDir,path.basename(file)+'.'+crypto.randomUUID()+'.partial');try{fs.writeFileSync(temp,bytes);fs.renameSync(temp,file);}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}}
function collect(options={}){const base=options.base||DEFAULT_BASE,rel=options.rel||DEFAULT_REL,hold=options.hold||DEFAULT_HOLD,manifestFile=path.join(base,'MTK Rel','local-source-manifest.json');fs.mkdirSync(base,{recursive:true});let previous={};try{previous=JSON.parse(fs.readFileSync(manifestFile,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const next={...previous},errors=[];
 function copy(source,folder,key){try{const before=fs.statSync(source),bytes=fs.readFileSync(source),after=fs.statSync(source);if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||bytes.length!==after.size)throw Error('파일 저장 중입니다. 다음 확인 때 다시 시도합니다.');const name=path.basename(source),digest=hash(bytes),dest=path.join(base,folder,name);fs.mkdirSync(path.dirname(dest),{recursive:true});if(!fs.existsSync(dest)||hash(fs.readFileSync(dest))!==digest)writeAtomic(dest,bytes);const old=previous[key];const revision=old&&old.hash===digest&&old.name===name?old.revision:(old?.revision||0)+1;next[key]={name,hash:digest,revision,relative:folder+'/'+name,id:key+':'+revision+':'+digest,size:bytes.length};}catch(e){errors.push(key+': '+e.message);}}
 try{for(const x of selectLatest(fs.readdirSync(rel)))copy(path.join(rel,x.name),'MTK Rel','rel:'+x.customer);}catch(e){errors.push('REL: '+e.message);}
 copy(hold,'MNT Hold','hold');
 copy(options.daily||DEFAULT_DAILY,'Daily','daily');
 try{const folder=options.npi||DEFAULT_NPI,names=fs.readdirSync(folder,{withFileTypes:true}).filter(e=>e.isFile()&&!e.name.startsWith('~$')&&/\.xls[xm]?$/i.test(e.name)).map(e=>e.name).sort();
  const keys=new Set(names.map(n=>'npi:'+n));for(const key of Object.keys(next))if(key.startsWith('npi:')&&!keys.has(key))delete next[key];
  for(const name of names)copy(path.join(folder,name),'NPI status','npi:'+name);
 }catch(e){errors.push('npi: '+e.message);}
 try{
  const folder=options.dedicated||DEFAULT_DEDICATED;
  const name=latestDedicated(fs.readdirSync(folder,{withFileTypes:true}).filter(entry=>entry.isFile()).map(entry=>entry.name));
  if(!name)throw Error('MTK 지정 장비 등록_YYMMDD Excel을 찾을 수 없습니다.');
  copy(path.join(folder,name),'Dedicated machine','dedicated');
 }catch(e){errors.push('dedicated: '+e.message);}

 try{const folder=options.csr||'C:/Users/seungeon.kim/OneDrive - 江苏长电科技股份有限公司/문서/SCK/SPEC/[Customer] MTK',candidates=fs.readdirSync(folder).map(name=>({name,m:/^MTK CSR Gap analysis report (\d{4})_WW(\d{1,2})\.xlsx$/i.exec(name)})).filter(x=>x.m&&+x.m[2]>=1&&+x.m[2]<=53).sort((a,b)=>(+b.m[1]*100+ +b.m[2])-(+a.m[1]*100+ +a.m[2]));if(!candidates.length)throw Error('CSR 원본 Excel이 없습니다.');copy(path.join(folder,candidates[0].name),'CSR','csr');}catch(e){errors.push('csr: '+e.message);}
 for(const folder of ['CSR','MTK Rel' ,'MNT Hold','Daily','NPI status'])fs.mkdirSync(path.join(base,folder),{recursive:true});
 if(JSON.stringify(next)!==JSON.stringify(previous))writeAtomic(manifestFile,JSON.stringify(next,null,2),path.join(base,'MTK Rel'));
 return {entries:next,errors};
}
module.exports={collect,selectLatest,latestDedicated};
