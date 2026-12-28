'use strict';
// Structural patches are disjoint from the in-place graph. Recover forward from
// recorded file identities. Never use a path supplied by the recovery journal.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { check, confined, plain, installPath, folder, atomic, system } = require('./local');
const { guardPaths } = require('./guard');
const conflict = '补丁路径已被占用、受保护或文件身份发生变化。已停止，请用 Steam 验证。';
const invalid = '文件变更记录与本次补丁不匹配，请用 Steam 验证。';
const key = f => f.size + ':' + f.sha_content;
function classify(old, next) {
  const a = new Map(old.map(f => [f.filename,f]));
  const b = new Map(next.map(f => [f.filename,f]));
  const outgoing = old.filter(f => !b.has(f.filename));
  const incoming = next.filter(f => !a.has(f.filename));
  const names = new Map(outgoing.map(f => [f.filename.toLowerCase(),f]));
  const unique = files => {
    const m = new Map();
    for (const f of files) m.set(key(f),m.has(key(f)) ? null : f);
    return m;
  };
  const src = unique(outgoing), dest = unique(incoming), paired = new Set(), layout = [];
  for (const f of [...outgoing,...incoming]) {
    check(/^[a-f0-9]{40}$/.test(f.sha_content), '缺少可用的文件哈希');
    confined(process.cwd(),f.filename);
    check(!/\.(?:ark|arkprofile|arktribe|arktributetribe|sav|bak|mod)$/i.test(f.filename) &&
      !/^GameUserSettings\.ini$/i.test(path.basename(f.filename)),conflict);
  }
  for (const f of incoming) {
    const same = names.get(f.filename.toLowerCase());
    const match = same || (dest.get(key(f)) && src.get(key(f)));
    if (same) check(key(same) === key(f) && path.dirname(same.filename) === path.dirname(f.filename),conflict);
    if (match && !paired.has(match)) {
      paired.add(match);
      layout.push({kind:'renamed', from:match.filename, to:f.filename, hash:f.sha_content, size:f.size});
    } else {
      check(!same,conflict);
      layout.push({kind:'added', to:f.filename, hash:f.sha_content, size:f.size,
        ops:f.chunks.map(c=>({offset:c.offset,len:c.cb_original,compressed:c.cb_compressed,sha:c.sha}))});
    }
  }
  for (const f of outgoing) if (!paired.has(f))
    layout.push({kind:'removed', from:f.filename, hash:f.sha_content, size:f.size});
  return {layout, retained:old.filter(f=>b.has(f.filename)),existing:next.filter(f=>a.has(f.filename))};
}
function ownership(jobs, witnesses) {
  const affected = new Map();
  for (const j of jobs) for (const r of j.layout)
    for (const n of [r.from,r.to].filter(Boolean)) {
      const k = n.toLowerCase();
      check(!affected.has(k) || affected.get(k) === j,conflict);
      affected.set(k,j);
    }
  for (const j of [...jobs,...witnesses]) for (const n of j.ownership)
    check(!affected.has(n) || affected.get(n) === j, '无法核实全部已安装内容库的文件归属，请使用 Steam 更新。');
}
function exists(file) {
  return !!fs.lstatSync(file,{throwIfNoEntry:false});
}
function parent(root, file, create = false) {
  installPath(root,true);
  let p = root;
  for (const name of path.relative(root,path.dirname(file)).split(path.sep).filter(Boolean)) {
    check(name !== '..',conflict);
    p = path.join(p,name);
    if (!exists(p)) {
      if (!create) return;
      fs.mkdirSync(p);
    }
    installPath(p,true);
  }
}
function fileID(p) {
  plain(p);
  const s = fs.lstatSync(p,{bigint:true});
  check(s.ino !== 0n && s.isFile() && s.nlink === 1n,conflict);
  return String(s.dev) + '-' + String(s.ino);
}
function preflight(g,jobs,recover) {
  const entries = [];
  for (const j of jobs) for (const r of j.layout || []) {
    const from = r.from && confined(g.root,r.from);
    const to = r.to && confined(g.root,r.to);
    const caseOnly = from && to && from.toLowerCase() === to.toLowerCase();
    for (const p of [from,to].filter(Boolean)) {
      parent(g.root,p);
      if (exists(p)) installPath(p);
    }
    if (!recover) {
      if (from) check(plain(from).size === r.size,conflict);
      if (to && !caseOnly) check(!exists(to),conflict);
    }
    entries.push({j,r,from,to,caseOnly});
  }
  return entries;
}
function exact(entry,p) {
  if (!p || !exists(p)) return false;
  if (!entry.caseOnly || p === entry.slot) return true;
  return fs.readdirSync(path.dirname(p)).includes(path.basename(p));
}
function locate(entry) {
  const present = [entry.from,entry.slot,entry.to].filter(p => exact(entry,p));
  check(present.length === 1 && fileID(present[0]) === entry.id,conflict);
  return present[0];
}
async function validate(p,e,digest,step) {
  check(plain(p).size === e.r.size && fileID(p) === e.id &&
    await digest(p, step) === e.r.hash && fileID(p) === e.id,conflict);
}
function manifestChecks(jobs, witnesses = []) {
  if (!jobs.some(j=>j.layout?.length)) return jobs;
  // Authenticate deletions as well as the target: never trust a local claim
  // that an arbitrary file was previously shipped by Steam.
  return [...jobs, ...jobs.filter(j=>j.layout?.some(r=>r.from))
    .map(j=>({d:{...j.d,target:j.d.old},targetHash:j.sourceHash})), ...witnesses];
}
async function prepare(g,jobs,identity,recover,digest,oldStep,gate,inspectOnly=false) {
  check(!inspectOnly || recover,invalid);
  const entries = preflight(g,jobs,recover);
  if (!entries.length) return null;
  const log = path.join(g.work,'layout.json');
  const plan = crypto.hash('sha256',identity);
  let record;
  if (recover) {
    check(exists(log) && plain(log).size < 16*1024**2,invalid);
    record = JSON.parse(fs.readFileSync(log,'utf8'));
    check(record?.plan === plan && /^[0-9a-f]{32}$/.test(record.nonce) &&
      Array.isArray(record.ids) && record.ids.length === entries.length,invalid);
  } else record = {plan,nonce:crypto.randomBytes(16).toString('hex'),ids:[]};
  const dir = path.join(g.work,'layout-'+record.nonce);
  if (recover) plain(dir,true);
  else { check(!exists(dir),conflict); folder(dir); }
  check(plain(dir,true).dev === plain(g.root,true).dev,conflict);
  for (const [i,e] of entries.entries()) {
    await gate();
    e.slot = path.join(dir,String(i)+'.part');
    if (!recover) {
      if (!e.from) fs.writeFileSync(e.slot,Buffer.alloc(0),{flag:'wx',flush:true});
      record.ids.push(fileID(e.from || e.slot));
    }
    e.id = record.ids[i];
    const current = locate(e);
    if (inspectOnly) continue;
    if (e.from) await validate(current,e,digest,async n=>{
      if (!recover) oldStep(n,e.j.d,e.r.from);
      await gate();
    });
    else if (current === e.to) await validate(current,e,digest);
  }
  if (!recover) atomic(log,JSON.stringify(record));
  return {entries,dir,log,record,recover};
}
async function allocated(g,jobs,identity) {
  const tx = await prepare(g,jobs,identity,true,null,null,async()=>{},true);
  let bytes = 0;
  for (const e of tx?.entries || []) {
    if (e.from) continue;
    const st = plain(locate(e));
    if (st.size === e.r.size) bytes += Math.min(e.r.size, (st.blocks || 0) * 512);
  }
  return bytes;
}
// A crash after staging can leave the original copy source overwritten
// or already renamed. Reuse a complete addition only after matching both
// its recorded file identity and target digest. Never trust a partial slot.
async function resumeAdditions(g,plan,gate){
  if(!plan.jobs.some(j=>j.layout?.some(r=>r.kind==='added')))return 0;
  const E=require('./engine');
  const tx=await prepare(g,plan.jobs,E.identityOf(plan),true,null,null,gate,true);
  let completed=0;
  for(const e of tx.entries){
    if(e.from)continue;
    const p=locate(e);
    e.r.complete=plain(p).size===e.r.size && await E.digest(p,gate)===e.r.hash;
    if(e.r.complete)completed+=e.r.size;
    else check(p===e.slot,conflict);
  }
  for(const j of plan.jobs){
    const need=new Set();
    for(const f of j.plan.files)for(const o of f.ops)if(o.type==='download')need.add(o.sha);
    for(const r of j.layout||[])if(r.kind==='added' && !r.complete)
      for(const o of r.ops)need.add(o.sha);
    for(const [hash,op] of j.downloads)if(!need.has(hash)){
      j.downloads.delete(hash);
      j.counts.download-=op.compressed;
      j.counts.cache-=op.len;
    }
    for(const hash of j.refs?.keys()||[])if(!need.has(hash))j.refs.delete(hash);
  }
  return completed;
}
async function stage(tx,g,cached,digest,step) {
  if (!tx) return;
  const pending = tx.entries.filter(e=>!e.from && locate(e) === e.slot);
  if (!pending.length) return;
  const writer = await guardPaths(pending.map(e=>e.slot));
  try {
    for (const e of pending) {
      check(locate(e) === e.slot,conflict);
      if(tx.recover && e.r.complete){
        await validate(e.slot,e,digest);
        step(e.r.size,e.j.d,e.r.to);
        continue;
      }
      await writer.truncate(e.slot,e.r.size);
      let bytes = 0;
      // The manifest already guarantees contiguous ranges. Keep each
      // hash check, but amortize worker round trips on small adjacent blocks.
      for (let i=0;i<e.r.ops.length;) {
        const offset=e.r.ops[i].offset,blocks=[];
        let length=0;
        do {
          const op=e.r.ops[i++];
          const buf=cached(g,e.j,op);
          check(buf && buf.length===op.len && op.offset===offset+length,'下载缓存损坏');
          blocks.push(buf);
          length+=buf.length;
        } while(i<e.r.ops.length && blocks.length<16 && length+e.r.ops[i].len<=4*1024**2);
        await writer.write(e.slot,offset,blocks);
        step(length,e.j.d,e.r.to);
        bytes += length;
        if (bytes >= 64 * 1024**2) { await writer.sync(); bytes=0; }
      }
      await writer.sync();
      await validate(e.slot,e,digest);
    }
  } finally { await writer.close(); }
}
// Windows File.Move fails if the destination exists. fs.rename would replace it.
// Paths travel in JSON through stdin, never through command interpolation.
function moveBatch(moves) {
  if (!moves.length) return;
  const ps=system(path.join('WindowsPowerShell','v1.0','powershell'));
  const command = [
    "$ErrorActionPreference='Stop'",
    '$reader=[IO.StreamReader]::new([Console]::OpenStandardInput(),[Text.Encoding]::UTF8)',
    '$moves=ConvertFrom-Json -InputObject ($reader.ReadToEnd())',
    'foreach ($pair in $moves) { [IO.File]::Move($pair.source,$pair.destination) }',
  ].join(';');
  try {
    execFileSync(ps,['-NoProfile','-NonInteractive','-Command',command],{
      input:Buffer.from(JSON.stringify(moves)),cwd:path.dirname(ps),windowsHide:true,
      stdio:['pipe','ignore','ignore'],timeout:120000,
    });
  } catch {throw Error(conflict);}
}
async function install(tx,g,digest,step,checkIdle) {
  if (!tx) return null;
  const {entries,dir}=tx;
  for (const first of [true,false]) {
    checkIdle(g);
    plain(dir,true);
    const moves=[];
    for (const e of entries) {
      if (e.from) parent(g.root,e.from);
      if (e.to) parent(g.root,e.to,true);
      const current=locate(e);
      if (first && e.from && current === e.from) {
        // A long in-place job may have elapsed since the first source check.
        await validate(current,e,digest);
        moves.push({source:e.from,destination:e.slot});
      }
      if (!first && e.to && current === e.slot)
        moves.push({source:e.slot,destination:e.to});
      step(0,e.j.d,e.r.to || e.r.from);
    }
    if (moves.length) checkIdle(g);
    moveBatch(moves);
  }
  const destinations=entries.map(e=>e.to || e.slot);
  const guard=await guardPaths(destinations);
  const verify=()=>{
    guard.check();
    for(const e of entries) check(locate(e) === (e.to || e.slot),conflict);
  };
  try {
    verify();
    for(const e of entries) await validate(e.to || e.slot,e,digest,
      e.to ? n=>step(n,e.j.d,e.r.to) : undefined);
    verify();
    return {check:verify,close:guard.close};
  } catch (error) {await guard.close();throw error;}
}
async function cleanup(tx,digest) {
  if (!tx) return;
  // Only called after the ACF commit. Never delete an installation path.
  for (const e of tx.entries) if (!e.to) {
    check(locate(e) === e.slot,conflict);
    await validate(e.slot,e,digest);
    fs.unlinkSync(e.slot);
  }
  fs.rmdirSync(tx.dir);
  plain(tx.log);
  fs.unlinkSync(tx.log);
}
module.exports={resumeAdditions,allocated,classify,ownership,preflight,manifestChecks,prepare,stage,install,cleanup};
