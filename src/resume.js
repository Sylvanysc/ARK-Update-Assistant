'use strict';
// Optional, per-user download checkpoints. Never load an installed path, chunk
// offset or write instruction from disk. Reconstruct them from the live plan.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const L=require('./local');
const maxBytes=24*1024**2;
function identity(st){
  if(!st?.ino || !st.birthtimeNs || !st.ctimeNs || !st.mtimeNs)return null;
  return [st.dev,st.ino,st.size,st.birthtimeNs,st.ctimeNs,st.mtimeNs].join('/');
}
function slotOf(g,j,kind){
  return crypto.hash('sha256',JSON.stringify([g.root,j.d.id,kind]));
}
function clear(base,g,jobs){
  if(!base)return;
  const dir=path.join(base,'resume-v1');
  for(const j of jobs)for(const kind of ['sources','chunks','staging']){
    const file=path.join(dir,slotOf(g,j,kind)+'.json');
    try{L.plain(dir,true);L.plain(file);fs.unlinkSync(file);}catch{}
  }
}
function open(base,g,j,kind){
  if(!base || !g.root || !g.work || !j.sourceHash || !j.targetHash)return;
  try{
    const dir=path.join(base,'resume-v1');
    L.folder(dir);
    const secret=path.join(dir,'key.bin');
    if(!fs.existsSync(secret))fs.writeFileSync(secret,crypto.randomBytes(32),{flag:'wx',mode:0o600});
    if(L.plain(secret).size!==32)return;
    const key=fs.readFileSync(secret);
    const slot=slotOf(g,j,kind);
    const file=path.join(dir,slot+'.json');
    const context=JSON.stringify([kind==='sources'?2:1,slot,g.work,g.build,g.target,j.d.old,j.d.target,j.sourceHash,j.targetHash]);
    const mac=body=>crypto.createHmac('sha256',key).update(context).update(body).digest('hex');
    let entries=new Map();
    if(fs.existsSync(file) && L.plain(file).size<=maxBytes){
      const raw=fs.readFileSync(file,'utf8'),body=raw.slice(64);
      if(mac(body)===raw.slice(0,64))entries=new Map(JSON.parse(body));
    }
    let dirty=false, last=Date.now();
    function flush(){
      if(!dirty)return;
      dirty=false;last=Date.now();
      try{
        const body=JSON.stringify([...entries]);
        if(Buffer.byteLength(body)+64>maxBytes)return;
        L.plain(dir,true);
        if(fs.existsSync(file))L.plain(file);
        L.atomic(file,mac(body)+body);
      }catch{/* A full or read-only profile only costs another verification. */}
    }
    return {
      get(name,st){
        const row=entries.get(name);
        return row && row[0] && row[0]===identity(st)?row[1]:undefined;
      },
      set(name,st,value=true){
        const id=identity(st);
        if(!id || entries.size>=120000 && !entries.has(name))return;
        entries.set(name,[id,value]);dirty=true;
        if(kind!=='installed' && Date.now()-last>=30000)flush();
      },
      flush
    };
  }catch{return;}
}
// A successful target may become the source of a later patch. Bind the
// signed entry to the exact depot manifest, not the previous work folder.
function installed(base,g,j,writing=false){
  const hash=writing?j.targetHash:j.sourceHash;
  const manifest=writing?j.d.target:j.d.old;
  if(!base || !hash || !manifest)return;
  return open(base,{root:g.root,work:'installed',build:manifest,target:manifest},
    {d:{id:j.d.id,old:manifest,target:manifest},sourceHash:hash,targetHash:hash},'installed');
}
module.exports={open,clear,installed};
