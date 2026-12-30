'use strict';
const fs=require('node:fs'),path=require('node:path'),sea=require('node:sea');
const {hash,randomUUID}=require('node:crypto');
const L=require('./local');
function materialize(kind,names){
  if(!path.isAbsolute(process.env.LOCALAPPDATA||''))throw Error('No local profile');
  const root=path.join(process.env.LOCALAPPDATA,'ARK-Update-Assistant',kind);
  L.folder(root);
  const assets=names.map(n=>Buffer.from(sea.getAsset(n)));
  const dir=path.join(root,hash('sha256',Buffer.concat(assets)).slice(0,24));
  if(!fs.existsSync(dir)){
    const stage=path.join(root,randomUUID());
    fs.mkdirSync(stage);
    try{
      for(const [i,name] of names.entries())fs.writeFileSync(path.join(stage,name),assets[i],{flag:'wx'});
      fs.renameSync(stage,dir);
    }catch(e){
      fs.rmSync(stage,{force:true,recursive:true});
      if(!fs.existsSync(dir))throw e;
    }
  }
  L.plain(dir,true);
  if(fs.readdirSync(dir).length!==names.length)throw Error('Unexpected host files');
  for(const [i,name] of names.entries()){
    const file=path.join(dir,name);
    if(L.plain(file).size!==assets[i].length || !fs.readFileSync(file).equals(assets[i]))throw Error('Host mismatch');
  }
  return path.join(dir,names[0]);
}
module.exports={materialize};
