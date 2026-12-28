'use strict';
// External inputs never become in-place move instructions. Additions are
// assembled before the first overwrite. Only outgoing files (moved last)
// and read-only Steam staging can also feed the in-place writer.
const fs=require('node:fs'),path=require('node:path'),L=require('./local');
const changed='复用来源已变化，请重新检测。';
const same=(a,b)=>require('./engine').sameChunk(a,b);
function plan(old,layout,downloads,repairs){
  const refs=new Map();
  if(!layout.length || !downloads.size)return refs;
  const outgoing=new Set(layout.map(r=>r.from).filter(Boolean));
  const added=new Set(layout.filter(r=>r.kind==='added').map(r=>r.to));
  for(const f of old){
    const file=f.filename;
    for(const c of repairs?.get(file)?.sources ?? f.chunks){
      const op=downloads.get(c.sha);
      if(!op || op.len!==c.cb_original || !(added.has(op.file)||outgoing.has(file)))continue;
      refs.set(op.sha,{file,offset:c.offset,op});
      downloads.delete(op.sha);
    }
  }
  return refs;
}
function location(g,ref){
  return L.confined(ref.stage?path.join(g.apps,'downloading','2399830'):g.root,ref.file);
}
function block(fd,offset,len){
  const buf=Buffer.allocUnsafe(len);
  for(let n=0;n<len;){
    const got=fs.readSync(fd,buf,n,len-n,offset+n);
    if(!got)return null;
    n+=got;
  }
  return buf;
}
function account(j){
  let cache=0,download=0;
  for(const op of j.downloads.values()){cache+=op.len;download+=op.compressed;}
  Object.assign(j.counts,{cache,download});
}
// A single open per candidate file. A failed probe never authorizes reuse.
// Grouping by target file also lets a valid second occurrence cover a
// truncated first occurrence, even at a different manifest boundary.
async function inspect(g,jobs,gate,onProbe,resumeDir){
  let staged=0,local=0,volume=0,checked=0,skipped=0;
  for(const j of jobs){
    if(!j.refs)continue;
    const groups=new Map();
    const verified=new Map(j.plan.files.filter(f=>f.checked).map(f=>[f.filename,f.checked]));
    for(const ref of j.refs.values()){
      j.downloads.set(ref.op.sha,ref.op);
      if(!ref.stage){
        if(!groups.has(ref.file))groups.set(ref.file,[]);
        groups.get(ref.file).push(ref);
      }
    }
    j.refs.clear();
    let index;
    async function probe(file,rows,stage,size){
      const p=location(g,{file,stage});
      let fd,st;
      try{
        if(!fs.existsSync(p))return;
        st=L.plainExact(p);
        fd=fs.openSync(p,'r');
      }catch(e){
        if(['ENOENT','EBUSY','EACCES','EPERM'].includes(e.code))return;
        throw e;
      }
      try{
        if(!same(st,fs.fstatSync(fd,{bigint:true})))return;
        // repairSources already authenticated these exact ranges. The
        // writer will still re-hash each block under its live handle.
        if(!stage && verified.has(file) && same(st,verified.get(file))){
          for(const ref of rows){
            j.refs.set(ref.op.sha,{...ref,st});
            j.downloads.delete(ref.op.sha);
            local+=ref.op.len;
          }
          return;
        }
        // Probe a bounded number of common displacements, then follow
        // a successful shift. Never perform a byte-by-byte sliding scan.
        const delta=stage?Number(st.size)-size:0;
        const shifts=stage?[...new Set([delta,4096,-4096,65536,-65536])]
          .filter(n=>n && Math.abs(n)<=1024**2):[];
        // Save only exact target-position hits in the authenticated,
        // file-identity-bound checkpoint. Re-probe all displaced matches.
        const saved=stage && index?.get(file,st);
        const bits=stage && index && (saved?Buffer.from(saved,'base64'):Buffer.alloc(Math.ceil(rows.length/8)));
        let shift=0,probes=8,extra=0,dirty=false;
        for(const [i,row] of rows.entries()){
          if(!j.downloads.size)break;
          const len=stage?row.cb_original:row.op.len;
          if(bits && (bits[i>>3]&(1<<(i&7)))){
            const op=j.downloads.get(row.sha);
            if(op && op.len===len){
              j.refs.set(row.sha,{file,stage,offset:row.offset,op,st});
              j.downloads.delete(row.sha);
              staged+=len;skipped+=len;
            }
            continue;
          }
          const attempt=displacement=>{
            const offset=row.offset+displacement;
            if(offset<0 || BigInt(offset+len)>st.size)return false;
            const buf=block(fd,offset,len);
            if(!buf)return false;
            volume+=len;
            const hash=L.sha(buf),op=j.downloads.get(hash);
            if(bits && !displacement && hash===row.sha){
              bits[i>>3]|=1<<(i&7);
              dirty=true;
            }
            if(!op || len!==op.len || (!stage && hash!==row.op.sha))return false;
            j.refs.set(hash,{file,stage,offset,op,st});
            j.downloads.delete(hash);
            if(stage)staged+=len;else local+=len;
            return true;
          };
          if(!attempt(shift) && stage && j.downloads.has(row.sha)){
            if(shift && attempt(0))shift=0;
            else if(len>=65536 && probes>0 && extra<16*1024**2){
              for(const n of shifts){
                if(n===shift)continue;
                if(probes<=0 || extra+len>16*1024**2)break;
                probes--;extra+=len;
                if(attempt(n)){shift=n;break;}
              }
            }
          }
          if(volume>=16*1024**2){
            checked+=volume;volume=0;
            onProbe?.({checked,staged,local});
            await new Promise(resolve=>setImmediate(resolve));
            await gate();
          }
        }
        L.check(same(st,L.plainExact(p)),changed,'ARK-3303');
        if(dirty)index.set(file,st,bits.toString('base64'));
      }finally{fs.closeSync(fd);}
    }
    for(const [file,rows] of groups){
      await gate();
      await probe(file,rows,false);
    }
    if(g.partial && j.downloads.size){
      const affected=new Set(j.plan.files.map(f=>f.filename));
      for(const r of j.layout)if(r.to)affected.add(r.to);
      index=require('./resume').open(resumeDir,g,j,'staging');
      try{
        for(const f of j.manifests.newM.files){
          if(!j.downloads.size)break;
          if(!affected.has(f.filename) || !f.chunks.length)continue;
          await gate();
          await probe(f.filename,f.chunks,true,f.size);
        }
      }finally{index?.flush();}
    }
    j.stageInspected=!!g.partial;
    account(j);
  }
  return {staged,local,skipped};
}
function validate(g,jobs){
  for(const j of jobs){
    const seen=new Set();
    for(const ref of j.refs?.values()||[]){
      if(!ref.st || seen.has(ref.st))continue;
      seen.add(ref.st);
      const p=location(g,ref);
      L.check(fs.existsSync(p) && same(ref.st,L.plainExact(p)),changed,'ARK-3303');
    }
  }
}
// Keep one handle per active job only during the write phase. Close before
// structural moves and on every exception. Each consumer verifies its bytes.
function close(j){
  if(j.reader?.fd!=null)fs.closeSync(j.reader.fd);
  delete j.reader;
}
function read(g,j,op,ref){
  const p=location(g,ref);
  const pool=j.reader;
  if(pool?.fd!=null && pool.path!==p){
    fs.closeSync(pool.fd);pool.fd=null;
  }
  const fd=pool?.fd??fs.openSync(p,'r');
  try{
    if(pool?.fd==null){
      const st=L.plainExact(p);
      L.check(same(st,fs.fstatSync(fd,{bigint:true})) && (!ref.st||same(st,ref.st)),changed,'ARK-3303');
      if(pool)Object.assign(pool,{fd,path:p});
    }
    const buf=block(fd,ref.offset,op.len);
    L.check(buf && L.sha(buf)===op.sha,changed,'ARK-3303');
    return buf;
  }finally{if(pool?.fd!==fd)fs.closeSync(fd);}
}
module.exports={plan,inspect,read,validate,close};
