const fs=require('fs'),path=require('path'),crypto=require('crypto'),{execFile}=require('child_process');
function start({base,root}){
 const directory=path.join(base,'Sandisk NBM report'),receiptsFile=path.join(directory,'nbm-cloud-receipts.json');
 let running=false;
 const log=message=>{try{fs.appendFileSync(path.join(base,'collector.log'),new Date().toISOString()+' NBM CLOUD '+message+'\n');}catch{}};
 async function tick(){
  if(running)return;running=true;
  try{
   fs.mkdirSync(directory,{recursive:true});let receipts={};
   if(fs.existsSync(receiptsFile))receipts=JSON.parse(fs.readFileSync(receiptsFile,'utf8'));
   const files=fs.readdirSync(directory).filter(name=>/^NBM Report\s+WW\d{1,2}_\d{6}(?:_[a-f0-9]+)?\.xlsx$/i.test(name)).sort();
   for(const name of files){
    const file=path.join(directory,name),before=fs.statSync(file),digest=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if(receipts[name]===digest)continue;
    await new Promise((resolve,reject)=>execFile(process.execPath,[path.join(root,'automation/import-nbm-once.mjs'),file],{windowsHide:true,timeout:120000},(error,stdout)=>error?reject(Error(name+': '+error.message)):resolve(stdout)));
    const after=fs.statSync(file);if(before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw Error(name+': source changed during upload');
    receipts[name]=digest;fs.writeFileSync(receiptsFile,JSON.stringify(receipts,null,2));log('VERIFIED '+name);
   }
  }catch(error){log('RETRY '+error.message);}finally{running=false;}
 }
 tick();setInterval(tick,60000).unref();return {tick};
}
module.exports={start};
