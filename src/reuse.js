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
// A move can borrow a block from a retained file which is not being
// patched. Do not discover a bad donor after the Steam client has exited.
async function moveAlternatives(g,j,stamps,repairs,gate){
  const groups=new Map(),mutable=new Set(j.plan.files.map(f=>f.filename));
  for(const f of j.plan.files)for(const op of f.ops){
    const src=op.src;
    if(!src || mutable.has(src.file) || stamps.has(src.file))continue;
    if(!groups.has(src.file))groups.set(src.file,new Map());
    groups.get(src.file).set(src.offset,op);
  }
  const failed=new Map(),alternatives=new Map();
  let bytes=0;
  async function check(file,rows,retry){
    await gate();
    const p=location(g,{file}),st=L.plainExact(p),fd=fs.openSync(p,'r');
    try{
      L.check(same(st,fs.fstatSync(fd,{bigint:true})),changed,'ARK-3303');
      for(const [offset,op] of rows){
        if(retry && !failed.has(op.sha))continue;
        const b=block(fd,offset,op.len);
        if(b && L.sha(b)===op.sha){
          if(retry){
            alternatives.set(op.sha,{file,offset,len:op.len});
            failed.delete(op.sha);
          }
        }else if(!retry){
          failed.set(op.sha,op);
          alternatives.set(op.sha,null);
        }
        bytes+=op.len;
        if(bytes>=16*1024**2){
          bytes=0;await new Promise(resolve=>setImmediate(resolve));await gate();
        }
      }
      L.check(same(st,L.plainExact(p)),changed,'ARK-3303');
    }finally{fs.closeSync(fd);}
  }
  for(const [file,rows] of groups)await check(file,rows,false);
  if(!failed.size)return;
  // Walk the manifest once on a miss, not once per duplicate. Never
  // introduce a move from a source that may be renamed during recovery.
  const outgoing=new Set(j.layout.map(r=>r.from));
  for(const f of j.manifests.oldM.files){
    if(!failed.size)break;
    const file=f.filename;
    if(f.flags&64 || outgoing.has(file) || (mutable.has(file) && !stamps.has(file)))continue;
    const rows=new Map();
    for(const c of repairs.get(file)?.sources ?? f.chunks){
      const op=failed.get(c.sha);
      if(!op || op.len!==c.cb_original || groups.get(file)?.has(c.offset))continue;
      rows.set(c.offset,op);
    }
    if(rows.size)await check(file,rows,true);
  }
  return alternatives;
}
// Try the requested positions first. A few widely spaced samples let a
// surviving middle or tail block reveal a shared shift despite a bad prefix.
function* positions(rows,downloads,shifts,size){
  const pending=i=>downloads.has(rows[i].sha);
  const first=rows.findIndex(r=>downloads.has(r.sha));
  if(first<0)return;
  const visited=new Uint8Array(rows.length);
  const end=rows.at(-1),delta=size-end.offset-end.cb_original;
  let last=rows.length-1;
  while(last>first && !pending(last))last--;
  const stride=Math.max(1,Math.min(256,Math.ceil((last-first+1)/16)));
  const samples=new Set([first,(first+last)>>>1,last,first+((last-first)>>>2),last-((last-first)>>>2)]);
  // Probe near each break, then back off on long corrupt or empty runs.
  // Keep the distributed anchors for surviving islands in large sparse files.
  let shift=0,misses=0,unresolved=first,nextProbe=first;
  for(let i=first;i<=last && downloads.size;i++){
    if(!pending(i))continue;
    const row=rows[i],len=row.cb_original;
    let hit=shift && (yield [i,shift]);
    if(!hit){
      visited[i]=1;
      hit=yield [i,0];
      if(hit)shift=0;
    }
    if(!hit && pending(i) && len>=65536 && (i>=nextProbe || samples.has(i))){
      // Multiple inserted gaps can produce an intermediate displacement
      // that is neither a single alignment step nor the total size delta.
      const candidates=shift && shift!==delta
        ? new Set([...shifts,shift+4096,shift-4096,shift+65536,shift-65536]) : shifts;
      for(const n of candidates){
        const offset=row.offset+n;
        if(!n || n===shift || Math.abs(n)>1024**2 || offset<0 || offset+len>size)continue;
        if(yield [i,n]){
          // Revisit the gap at the newly discovered displacement once.
          for(let k=unresolved;k<i;k++)if(pending(k))yield [k,n];
          shift=n;hit=true;
          break;
        }
      }
      if(!hit){
        // Keep at least a couple of independent probes per gap between
        // anchors. Otherwise a damaged anchor can hide a whole surviving run.
        nextProbe=i+Math.min(stride,2**Math.min(8,Math.floor(misses/3)));
        misses++;
      }
    }
    if(hit){
      visited[i]=1;
      misses=0;unresolved=nextProbe=i+1;
    }
  }
  // A missing hash may be at any other manifest boundary. Only search
  // while this file still needs data, never on behalf of an absent sibling.
  if(!downloads.size)return;
  const missing=new Set(),lengths=new Set();
  for(let i=first;i<=last;i++)if(pending(i)){
    missing.add(rows[i].sha);
    lengths.add(rows[i].cb_original);
  }
  for(let i=0;i<rows.length && missing.size;i++){
    if(visited[i] || !lengths.has(rows[i].cb_original))continue;
    yield [i,0,missing];
  }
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
    async function probe(file,rows,stage,size,alternate=false,donorLengths){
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
        if(!stage && !alternate && verified.has(file) && same(st,verified.get(file))){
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
        let dirty=false;
        if(bits && saved)for(const [i,row] of rows.entries()){
          if(!(bits[i>>3]&(1<<(i&7))))continue;
          const op=j.downloads.get(row.sha);
          if(op && op.len===row.cb_original){
            j.refs.set(row.sha,{file,stage,offset:row.offset,op,st});
            j.downloads.delete(row.sha);
            staged+=op.len;skipped+=op.len;
          }
        }
        const probes=stage && !donorLengths?positions(rows,j.downloads,shifts,Number(st.size)):null;
        let matched=false,k=0;
        while(j.downloads.size){
          const item=probes?probes.next(matched).value:k<rows.length?[k++,0]:null;
          if(!item)break;
          const [i,displacement,missing]=item,row=rows[i];
          const len=stage?row.cb_original:row.op.len;
          if(donorLengths && !donorLengths.has(len))continue;
          const offset=row.offset+displacement;
          matched=false;
          if(!stage && !j.downloads.has(row.op.sha))continue;
          if(offset<0 || BigInt(offset+len)>st.size)continue;
          const buf=block(fd,offset,len);
          if(!buf)continue;
          volume+=len;
          const hash=L.sha(buf),op=j.downloads.get(hash);
          matched=hash===(stage?row.sha:row.op.sha);
          if(bits && !displacement && matched){
            bits[i>>3]|=1<<(i&7);
            dirty=true;
          }
          if(op && len===op.len && (stage || matched)){
            j.refs.set(hash,{file,stage,offset,op,st});
            j.downloads.delete(hash);
            missing?.delete(hash);
            if(stage)staged+=len;else local+=len;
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
    // Look up alternate manifest locations only after a primary failed.
    // Additions are assembled before overwrites. For other destinations
    // only outgoing files are safe to read as external references.
    if(groups.size && j.downloads.size){
      const failed=new Map();
      for(const rows of groups.values())for(const ref of rows)
        if(j.downloads.has(ref.op.sha))failed.set(ref.op.sha,ref);
      const added=new Set(j.layout.filter(r=>r.kind==='added').map(r=>r.to));
      const outgoing=new Set(j.layout.map(r=>r.from).filter(Boolean));
      for(const f of j.manifests.oldM.files){
        if(!failed.size)break;
        const file=f.filename,rows=[];
        if(f.flags&64)continue;
        for(const c of f.chunks){
          const first=failed.get(c.sha);
          if(!first || first.op.len!==c.cb_original || (file===first.file && c.offset===first.offset))continue;
          if(added.has(first.op.file)||outgoing.has(file))rows.push({file,offset:c.offset,op:first.op});
        }
        if(!rows.length)continue;
        await gate();
        await probe(file,rows,false,undefined,true);
        for(const r of rows)if(!j.downloads.has(r.op.sha))failed.delete(r.op.sha);
      }
    }
    if(g.partial && j.downloads.size){
      const affected=new Set(j.plan.files.map(f=>f.filename));
      for(const r of j.layout)if(r.to)affected.add(r.to);
      index=require('./resume').open(resumeDir,g,j,'staging');
      try{
        // Prefer exact positions. A file with no pending target of its own
        // can still contain a sibling's misplaced block. Defer these donors
        // until direct matches are exhausted. Never rescan a sparse tail hit.
        const donors=[];
        for(const f of j.manifests.newM.files){
          if(!j.downloads.size)break;
          if(!affected.has(f.filename) || !f.chunks.length)continue;
          if(!f.chunks.some(c=>j.downloads.has(c.sha))){
            donors.push(f);
            continue;
          }
          await gate();
          await probe(f.filename,f.chunks,true,f.size);
        }
        if(donors.length && j.downloads.size){
          const lengths=new Set();
          for(const op of j.downloads.values())lengths.add(op.len);
          for(const f of donors){
            if(!j.downloads.size)break;
            await gate();
            await probe(f.filename,f.chunks,true,f.size,false,lengths);
          }
        }
      }finally{index?.flush();}
    }
    j.stageInspected=!!g.partial;
    account(j);
  }
  return {staged,local,skipped};
}
// After an interrupted write the target itself can outlive the cache.
// Never lend these bytes to a different offset. Every consumer of a hash
// must already be complete, and the writer rechecks it under guard.
async function alreadyWritten(g,jobs,gate,resumeDir){
  const E=require('./engine');
  for(const j of jobs){
    if(!j.downloads.size)continue;
    const candidates=new Set(),stamps=new Map();
    stamps.index=require('./resume').open(resumeDir,g,j,'chunks');
    let count=0;
    try{
      for(const op of j.downloads.values()){
        if(!E.cacheHit(g,j,op,stamps))candidates.add(op.sha);
        stamps.clear();
        if(++count%32===0){await new Promise(resolve=>setImmediate(resolve));await gate();}
      }
    }finally{stamps.index?.flush();}
    for(const row of j.layout||[])if(row.kind==='added' && !row.complete)
      for(const op of row.ops)candidates.delete(op.sha);
    if(!candidates.size)continue;
    const verified=new Set();
    for(const f of j.plan.files){
      if(!candidates.size)break;
      let fd;
      try{
        for(const op of f.ops){
          if(op.type!=='download' || !candidates.has(op.sha))continue;
          if(fd===undefined){
            const file=L.confined(g.root,f.filename);
            if(fs.existsSync(file)){
              L.installPath(file);
              fd=fs.openSync(file,'r');
            }else fd=null;
          }
          const buf=fd===null?null:block(fd,op.offset,op.len);
          if(buf && L.sha(buf)===op.sha)verified.add(op.sha);
          else candidates.delete(op.sha);
          if(++count%16===0){await new Promise(resolve=>setImmediate(resolve));await gate();}
        }
      }finally{if(fd!=null)fs.closeSync(fd);}
    }
    for(const hash of verified)if(candidates.has(hash)){
      (j.written??=[]).push(j.downloads.get(hash));
      j.downloads.delete(hash);
    }
    account(j);
  }
}
function validateAudited(g,jobs){
  for(const j of jobs)for(const [name,st] of j.audited||[]){
    const p=location(g,{file:name});
    L.check(fs.existsSync(p) && same(st,L.plainExact(p)),changed,'ARK-3303');
  }
}
function validate(g,jobs){
  validateAudited(g,jobs);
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
module.exports={plan,moveAlternatives,inspect,read,alreadyWritten,validate,validateAudited,close};
