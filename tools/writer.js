'use strict';
const fs=require('node:fs'),path=require('node:path');
const {hash,randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');

function compile(force=false){
  const src=path.resolve(__dirname,'../src/Writer.cs');
  const dir=path.resolve(__dirname,'../dist/writer',hash('sha256',fs.readFileSync(src)).slice(0,24));
  const exe=path.join(dir,'ARK-Writer.exe');
  if(!force && fs.existsSync(exe))return exe;
  fs.mkdirSync(dir,{recursive:true});
  const tmp=path.join(dir,randomUUID()+'.exe');
  try{
    execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),
      ['/nologo','/codepage:65001','/target:exe','/platform:x64','/optimize+','/out:'+tmp,src],
      {windowsHide:true,stdio:'inherit'});
    // Several Node test processes may build the same source concurrently.
    if(force || !fs.existsSync(exe)) {
      try {fs.renameSync(tmp,exe);}
      catch(e){if(force||!fs.existsSync(exe))throw e;}
    }
  }finally{fs.rmSync(tmp,{force:true});}
  return exe;
}
module.exports={compile};
