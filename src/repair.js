'use strict';
// Inspect only files used by this plan. Keep evidence is positional; content
// matches at a different offset are copy candidates, never proof of a keep.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const L=require('./local'),P=require('./plan');
const changed='检查期间游戏文件发生变化，请重新检测。';
function allowRepair(name){
  L.check(!/\.(ark|arkprofile|arktribe|arktributetribe|sav|bak|mod)$/i.test(name) &&
    !/^GameUserSettings\.ini$/i.test(path.basename(name)),
    '文件可能为用户配置，已保留原文件。','ARK-4001');
}
function recorded(g) {
  const marker=path.join(g.work,'started.json');
  if(!fs.existsSync(marker))return null;
  L.check(L.plain(marker).size<=16*1024**2,'恢复记录异常','ARK-2002');
  const rows=JSON.parse(fs.readFileSync(marker,'utf8'));
  return new Map(rows.filter(r=>Array.isArray(r[6])).map(r=>[r[0],new Set(r[6])]));
}
// Store only which chunks matched. Positions and hashes always come from the
// exact pair of manifests bound to the checkpoint, including duplicate blocks.
function encode(proof,old,next){
  if(!proof)return true;
  const good=new Set(proof.sources),bits=Buffer.alloc(Math.ceil((old.chunks.length+next.chunks.length)/8));
  let i=0;
  for(const spec of [old,next])for(const c of spec.chunks){
    if(good.has(c))bits[i>>3]|=1<<(i&7);
    i++;
  }
  return [proof.actual,bits.toString('base64'),proof.displaced];
}
function decode([actual,mask,displaced],old,next,size){
  const sources=[],keep=new Set(),bits=Buffer.from(mask,'base64');
  let i=0;
  for(const spec of [old,next])for(const c of spec.chunks){
    if(bits[i>>3]&(1<<(i&7))){
      sources.push(c);
      if(spec===next)keep.add(c.offset);
    }
    i++;
  }
  // A displaced match stores only a manifest boundary index and digest.
  // Never accept file names, byte offsets or lengths from a checkpoint.
  for(const [track,index,sha] of displaced||[]){
    const c=(track?next:old).chunks[index];
    if(c && c.offset+c.cb_original<=size)sources.push({...c,sha});
  }
  return {actual,sources,keep,size};
}
async function scan(file,old,next,size,gate,progress,wanted){
  const displaced=[];
  const sources=[],keep=new Set(),stream=crypto.createHash('sha1');
  // Stream the actual bytes once, including the tail of a truncated block.
  // Simultaneously match both layouts, even if the target boundaries changed.
  const aligned=old.chunks.length===next.chunks.length && old.chunks.every((c,i)=>
    c.offset===next.chunks[i].offset && c.cb_original===next.chunks[i].cb_original);
  const tracks=(aligned?[old]:[old,next]).map(spec=>({chunks:spec.chunks,index:0,hash:null}));
  let start=0;
  for await(const buf of fs.createReadStream(file,{highWaterMark:4*1024**2})){
    stream.update(buf);
    for(const t of tracks){
      while(t.index<t.chunks.length){
        const c=t.chunks[t.index],end=c.offset+c.cb_original;
        if(c.offset>=start+buf.length || end>size)break;
        const part=buf.subarray(Math.max(0,c.offset-start),end-start);
        const done=end<=start+buf.length;
        let digest;
        if(!t.hash && done)digest=crypto.hash('sha1',part);
        else {
          t.hash??=crypto.createHash('sha1');
          t.hash.update(part);
          if(!done)break;
          digest=t.hash.digest('hex');t.hash=null;
        }
        if(digest===c.sha){
          sources.push(c);
          if(t===tracks[1])keep.add(c.offset);
        }
        if(aligned && digest===next.chunks[t.index].sha){
          sources.push(next.chunks[t.index]);
          keep.add(c.offset);
        }
        if(digest!==c.sha && !(aligned && digest===next.chunks[t.index].sha) &&
           wanted(digest,c.cb_original)){
          sources.push({...c,sha:digest});
          displaced.push([t===tracks[1]?1:0,t.index,digest]);
        }
        t.index++;
      }
    }
    start+=buf.length;
    await progress(buf.length);await gate();
  }
  L.check(start===size,changed,'ARK-3303');
  return {sources,keep,size,displaced,actual:stream.digest('hex')};
}
async function repairSources(g,jobs,gate,step,{audit=false,recover=false,reviewed,resumeDir,onProbe}={}){
  const E=require('./engine'),saved=recover?recorded(g):null;
  const result={files:0,ready:0,reused:0,names:[]};
  for(const j of jobs){
    if(!j.manifests)continue;
    const {oldM,newM}=j.manifests;
    // Lazy, depot-scoped index. Do not allocate it for intact files.
    let targets;
    function wanted(hash,len){
      if(!targets){
        targets=new Map();
        for(const f of newM.files)if(!(f.flags&64))
          for(const c of f.chunks)targets.set(c.sha,c.cb_original);
      }
      return targets.get(hash)===len;
    }
    const index=resumeDir && (!recover || audit) ? require('./resume').open(resumeDir,g,j,'sources') : null;
    const installed=!recover && !audit && !g.reconcile && !g.partial && !g.interrupted &&
      !j.suspect?.size && !j.restored?.length && require('./resume').installed(resumeDir,g,j);
    const old=new Map(oldM.files.filter(f=>!(f.flags&64)).map(f=>[f.filename,P.fileForPatch(f)]));
    const repairs=new Map(),stamps=new Map(),selected=recover?(saved?.get(j.d.id) || new Set()):null;
    try{
      for(const raw of newM.files){
        if(raw.flags&64)continue;
        const next=P.fileForPatch(raw),name=next.filename,prev=old.get(name);
        if(!prev)continue;
        const unchanged=prev.sha_content===next.sha_content && prev.size===next.size;
        // The journal fixes the original layout and repair selection. A file
        // outside that selection may have changed since the interrupted audit.
        // A changed target already belongs to the replay graph and verifyNew.
        const recheck=recover && audit && unchanged && !selected.has(name);
        if(unchanged && !audit && !(recover?selected.has(name):j.suspect?.has(name)))continue;
        const file=L.confined(g.root,name);
        const current=recover && fs.lstatSync(file,{throwIfNoEntry:false});
        // Normal replay already checks each destination block. Rebuild its
        // source map only for an unexpected short length, never for an
        // unrelated oversized replacement. Missing files use prepare().
        if(recover && !selected.has(name) && !recheck &&
          (!current || current.size===prev.size || current.size===next.size ||
           current.size>Math.max(prev.size,next.size)))continue;
        if(recover && !current){
          // Give a lost retained file no possible source ranges. prepare()
          // and rebuild() handle it without changing the structural journal.
          allowRepair(name);
          repairs.set(name,{size:0,actual:L.sha(''),sources:[],keep:new Set()});
          result.files++;
          if(result.names.length<4)result.names.push(path.basename(name));
          continue;
        }
        const size=L.installPath(file).size,stamp=L.plainExact(file);
        if(reviewed?.has(name) && !E.sameChunk(reviewed.get(name),stamp))
          throw Object.assign(Error('原文件校验失败，请使用 Steam 验证游戏完整性'),
            {code:'ARK-4001',failedFile:path.basename(name)});
        const progress=n=>step(n,j.d,name);
        await gate();
        // Common case: one sequential digest. Scan per block only if inconsistent.
        const hit=(!recover || recheck) && (index?.get(name,stamp) ||
          (installed && size===prev.size && installed.get(name,stamp)===prev.sha_content));
        if(hit){
          result.skipped=(result.skipped||0)+size;
          await progress(size);
        }
        const digest=hit ? (hit===true?prev.sha_content:null) :
          size===prev.size && (!recover || recheck)?await E.digest(file,async n=>{await progress(n);await gate()}):null;
        if(digest!==prev.sha_content){
          allowRepair(name);
          L.check(!(next.size===0 && size>0),
            '文件可能为用户配置，已保留原文件。','ARK-4001');
          const proof=hit?decode(hit,prev,next,size):digest && size===next.size && digest===next.sha_content
            ? {size,actual:digest,sources:next.chunks,keep:new Set(next.chunks.map(c=>c.offset))}
            : await scan(file,prev,next,size,gate,digest?()=>{}:progress,wanted);
          repairs.set(name,proof);
          if(size===next.size && proof.actual===next.sha_content)result.ready++;
          else {
            result.files++;
            if(result.names.length<4)result.names.push(path.basename(name));
          }
        }
        L.check(E.sameChunk(stamp,L.plainExact(file)),changed,'ARK-3303');
        if(index && !hit && (!recover || recheck))index.set(name,stamp,encode(repairs.get(name),prev,next));
        stamps.set(name,stamp);
      }
    }finally{index?.flush();}
    // Unchanged files are outside verifyOld. Check only the ranges they
    // lend. Rebuild the dependency graph if a different source is needed.
    let next=repairs.size || selected?.size || j.rebuilt
      ? E.makeJob(j.d,oldM,newM,repairs) : j;
    const alternatives=await require('./reuse').moveAlternatives(g,next,stamps,repairs,gate);
    if(alternatives)next=E.makeJob(j.d,oldM,newM,repairs,alternatives);
    if(next!==j){
      // Keep the original manifest fingerprints and restored file selection.
      for(const key of ['plan','counts','downloads','refs','peak','ramLimit','ramPeak','spill'])
        if(key in next)j[key]=next[key];
      j.rebuilt=selected?[...selected]:[...repairs.keys()];
      for(const f of j.plan.files)if(repairs.has(f.filename))
        for(const op of f.ops)if(op.type!=='download')result.reused+=op.len;
    }
    for(const f of j.plan.files){
      f.checked=stamps.get(f.filename);
      stamps.delete(f.filename);
    }
    // Recheck the identity of audited but unmodified files before writing.
    j.audited=stamps;
  }
  const reuse=await require('./reuse').inspect(g,jobs,gate,onProbe,resumeDir);
  if(reuse.skipped)result.skipped=(result.skipped||0)+reuse.skipped;
  if(reuse.staged)result.staged=reuse.staged;
  if(reuse.local)result.local=reuse.local;
  return result;
}
module.exports={repairSources};
