'use strict';
const os = require('node:os');
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { check, plain, plainExact, installPath, folder, confined, sha, atomic, parse } = require('./local');
const { fileForPatch, fingerprint, loadManifest, buildPlan } = require('./plan');
const scratch = require('./stash');
const { guardFiles } = require('./guard');
const GiB = 2 ** 30;
const add = (items, map) => items.reduce((t, v) => t + map(v), 0);
const files = (m) => m.files.filter((f) => !(f.flags & 64));
const layoutOps = require('./layout');
const fail = '清单包含路径冲突或不支持的文件类型，请使用 Steam 更新。';
function makeJob(d, oldM, newM, repairs, alternatives) {
  const old = files(oldM).map(fileForPatch),
    next = files(newM).map(fileForPatch),
    map = new Map(old.map((f) => [f.filename.toLowerCase(), f]));
  check(!oldM.filenames_encrypted && !newM.filenames_encrypted, '本机清单已加密，请使用 Steam 更新');
  check(
    map.size === old.length &&
      new Set(next.map((f) => f.filename.toLowerCase())).size === next.length,
    fail,
  );
  for (const f of [...old, ...next]) {
    check(
      !f.linktarget && typeof f.filename === 'string' && Number.isSafeInteger(f.size) && f.size >= 0,
      fail,
    );
    let offset = 0;
    for (const c of f.chunks) {
      check(
        c.offset === offset &&
          /^[a-f0-9]{40}$/.test(c.sha) &&
          Number.isSafeInteger(c.cb_original) && Number.isSafeInteger(c.cb_compressed) &&
          c.cb_original > 0 &&
          c.cb_original <= 16 * 1024 ** 2 &&
          c.cb_compressed > 0,
        '清单数据块不连续',
      );
      offset += c.cb_original;
    }
    check(offset === f.size, '文件长度与清单不一致');
  }
  const targets = new Map(next.map(f => [f.filename, f.sha_content]));
  const { layout, retained, existing } = layoutOps.classify(old, next);
  // No in-place instruction may depend on a source that could already be moved on restart.
  const plan = buildPlan({files: retained}, {files: existing}, repairs, alternatives);
  check(!plan.deleted.length, fail);
  const downloads = new Map();
  for (const row of layout) if (row.kind === 'added')
    for (const op of row.ops) downloads.set(op.sha, { ...op, file: row.to });
  for (const f of plan.files) {
    const repaired=repairs?.get(f.filename);
    f.previous = repaired?.actual ?? map.get(f.filename.toLowerCase()).sha_content;
    f.expected = targets.get(f.filename);
    check(
      [f.previous, f.expected].every((h) => /^[a-f0-9]{40}$/.test(h)),
      '缺少可用的文件哈希',
    );
    for (const op of f.ops) if (op.type === 'download') downloads.set(op.sha, { ...op, file: f.filename });
  }
  const refs = require('./reuse').plan(old,layout,downloads,repairs);
  const added = layout.filter(row => row.kind === 'added');
  const extra = add(added, row => row.size);
  const counts = {
    added: added.length,
    removed: layout.filter(row => row.kind === 'removed').length,
    renamed: layout.filter(row => row.kind === 'renamed').length,
    download: add([...downloads.values()], (o) => o.compressed),
    cache: add([...downloads.values()], (o) => o.len),
    patch: plan.totals.move + plan.totals.download + extra,
    verify: add(plan.files, (f) => f.size) + add(layout, row => row.to ? row.size : 0),
    grow: extra + add(plan.files, (f) => Math.max(0, f.size - f.oldSize)),
  };
  // Check the complete graph before any modification, including later depots.
  const estimate = scratch.estimate(plan);
  return { d, manifests:{oldM,newM}, plan, layout, ownership: [...new Set([...old, ...next].map(f => f.filename.toLowerCase()))], ...estimate, sourceHash: fingerprint(oldM), targetHash: fingerprint(newM), refs, downloads, counts, size: add(next, (f) => f.size) };
}
function diskMargin({patch,cache,grow}) {
  const MiB = 2 ** 20;
  const volume = Math.max(patch,cache+grow);
  return Math.min(2*GiB, Math.max(256*MiB, Math.ceil(volume/(64*MiB))*MiB));
}
function summarize(jobs) {
  const totals = {};
  for (const key of ['download', 'cache', 'patch', 'verify', 'grow', 'added', 'removed', 'renamed'])
    totals[key] = add(jobs, (j) => j.counts[key]);
  Object.assign(totals, scratch.summary(jobs));
  totals.margin = diskMargin(totals);
  totals.reserve = totals.cache + totals.grow + totals.spill + totals.margin;
  return totals;
}
function localPlan(g, report = {}, onMarkers) {
  check(g.target !== g.build,'Steam 尚未生成目标版本。请在下载页开始更新，准备完成后暂停并重新检测。','ARK-1101');
  report.target = true;
  check(
    g.pending && g.target !== g.build && BigInt(g.target) > BigInt(g.build) && g.branch === 'public',
    '仅支持 Steam 已排队的公开分支更新','ARK-1105',
  );
  installPath(g.root, true);
  const dir = path.join(g.apps, 'downloading');
  if (fs.existsSync(dir)) plain(dir, true);
  const markers = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  onMarkers?.(markers);
  const jobs = [];
  for (const d of g.depots) {
    const matches = markers
      .map((s) => s.match(new RegExp('^depot_' + d.id + '_' + d.old + '_(\\d+)\\.delta$')))
      .filter(Boolean);
    if (!matches.length) continue;
    check(matches.length === 1, '存在多个更新目标，请先在 Steam 中刷新下载','ARK-1104');
    report.delta = true;
    const target = matches[0][1];
    const get = (id) => {
      const file = path.join(g.steam, 'depotcache', d.id + '_' + id + '.manifest');
      check(fs.existsSync(file), '缺少本地清单，请先在 Steam 下载页检查更新','ARK-1103');
      plain(file);
      let m;
      try { m = loadManifest(file); }
      catch (e) {
        if (e.code==='ARK-1106') throw e;
        check(false,'清单解析失败，请通过 Steam 刷新更新。','ARK-1106'); }
      check(+m.depot_id === d.id && String(m.gid_manifest) === id, '清单编号不匹配','ARK-1106');
      return m;
    };
    jobs.push(makeJob({ ...d, target, marker: matches[0][0] }, get(d.old), get(target)));
  }
  check(jobs.length,'未找到差分文件。请在 Steam 下载页开始更新，准备完成后暂停并重新检测。','ARK-1102');
  const totals = summarize(jobs);
  for (const {d} of jobs) {
    const src = path.join(dir, d.marker);
    const saved = path.join(g.work, 'steam-backup', d.marker);
    if (!fs.existsSync(saved)) totals.reserve += plain(src).size;
  }
  const renamedBytes = add(jobs, j => add(j.layout, r => r.kind === 'renamed' ? r.size : 0));
  const structural = jobs.some(j => j.layout.length);
  check(
    jobs.length && (totals.verify > 0 || structural) &&
      (!g.stage || g.stage === totals.verify || (structural && g.stage === totals.verify - renamedBytes)),
    'Steam 差分清单尚不完整。请先让 Steam 尝试更新，暂停后重新检测。','ARK-1107',
  );
  const witnesses = [];
  if (structural) {
    for (const d of g.depots) {
      if (jobs.some(j => j.d.id === d.id)) continue;
      const file = path.join(g.steam, 'depotcache', d.id + '_' + d.old + '.manifest');
      check(fs.existsSync(file), '无法核实全部已安装内容库的文件归属，请使用 Steam 更新。','ARK-1108');
      plain(file);
      const m = loadManifest(file);
      check(+m.depot_id === d.id && String(m.gid_manifest) === d.old, '清单编号不匹配','ARK-1106');
      witnesses.push({ d: {...d, target:d.old}, targetHash:fingerprint(m),
        ownership: files(m).map(f => f.filename.toLowerCase()) });
    }
  }
  validatePlan(g,jobs,witnesses);
  report.manifests = true;
  return { jobs, totals, witnesses };
}
function validatePlan(g,jobs,witnesses) {
  const used = new Set();
  for (const j of jobs)
    for (const f of j.plan.files) {
      const name = confined(g.root, f.filename).toLowerCase();
      check(!used.has(name), '内容库文件相互重叠');
      used.add(name);
    }
  if (jobs.some(j=>j.layout.length)) {
    layoutOps.ownership(jobs, witnesses);
    layoutOps.preflight(g, jobs, fs.existsSync(path.join(g.work, 'started.json')));
  }
}
// The lock covers the whole installation, including queries without a queued target.
// Never start a different transaction on top of a partly written installation.
function checkRecovery(g) {
  const parent = path.dirname(g.work);
  if (!fs.existsSync(parent)) return;
  plain(parent,true);
  for (const name of fs.readdirSync(parent)) {
    if (!/^\d+-\d+$/.test(name) || name.split('-')[0]!==g.build || name===path.basename(g.work)) continue;
    const other = path.join(parent,name);
    plain(other,true);
    check(!fs.existsSync(path.join(other,'started.json')),
      '存在其他目标版本的未完成写入，请使用 Steam 验证游戏完整性。','ARK-2002');
  }
}
function identityOf({jobs,witnesses}) {
  return JSON.stringify(layoutOps.manifestChecks(jobs,witnesses)
    .map(j=>[j.d.id,j.d.old,j.d.target,j.sourceHash,j.targetHash,...(j.rebuilt?.length?[j.restored||[],j.rebuilt]:j.restored?.length?[j.restored]:[])]));
}
// Accounting never authorizes a write. Recovery still validates the plan,
// authenticates manifests and checks all final hashes before commit.
async function space(g,plan,recover,writing=false) {
  const {jobs,totals} = plan;
  scratch.refresh(plan);
  let allocated = 0;
  if (recover) {
    try {
      const id = identityOf(plan), marker = path.join(g.work,'started.json');
      check(plain(marker).size === Buffer.byteLength(id) && fs.readFileSync(marker,'utf8') === id,'Invalid plan');
      allocated = await layoutOps.allocated(g,jobs,id);
      for (const j of jobs) for (const f of j.plan.files) {
        if (j.missing?.includes(f)) {
          if (writing && installPath(confined(g.root,f.filename)).size===f.size) allocated+=f.size;
          continue;
        }
        if (f.size <= f.oldSize) continue;
        const st = installPath(confined(g.root,f.filename));
        if (st.size === f.size) allocated += Math.max(0,Math.min(st.size,(st.blocks || 0)*512)-f.oldSize);
      }
    } catch(e) {
      if (e.code === 'INSTALL_REDIRECT') throw e;
      check(false,'恢复记录或文件与补丁不一致，请使用 Steam 验证游戏完整性。','ARK-2002');
    }
  }
  const cached = writing ? totals.cache : module.exports.cacheSize(g,jobs);
  // Each live cycle block has a second durable copy. Completed writes hold
  // up to 64 MiB of retired copies, plus one maximum-sized block
  // and up to 4 MiB of prefetched cycle sources.
  const journalBytes=g.durable ? jobs.reduce((max,j)=>{
    let protectedBytes=j.counts.patch||0;
    if(j.plan?.files && !j.peak){
      // No cycle stash. Only self-overlapping moves call journal.protect.
      protectedBytes=0;
      for(const f of j.plan.files)for(const o of f.ops||[])
        if(o.type==='move' && o.src.file.toLowerCase()===f.filename.toLowerCase() &&
           Math.abs(o.src.offset-o.offset)<o.len)protectedBytes+=o.len;
    }
    return Math.max(max,Math.min(protectedBytes,(j.peak||0)+84*1024**2));
  },0) : 0;
  const needed = journalBytes+(writing ? totals.grow + (totals.spill || 0) + (totals.margin ?? 2*GiB) - allocated : totals.reserve - cached - allocated);
  return {allocated,cached,needed,journalBytes};
}
const {checkRemote}=require('./manifest-check');
function validateSource(g, jobs, recover, rebuilding = false) {
  const names = new Set();
  for (const j of jobs)
    for (const f of j.plan.files) {
      const name = confined(g.root, f.filename);
      check(!names.has(name.toLowerCase()), '内容库文件冲突');
      names.add(name.toLowerCase());
      if(rebuilding && recover && j.missing?.includes(f) && !fs.existsSync(name))continue;
      const st = installPath(name);
      check(
        st.size === f.oldSize || (recover && st.size === f.size),
        '安装文件长度异常，请使用 Steam 验证',
      );
    }
  for (const j of jobs)
    for (const f of j.plan.files)
      for (const o of f.ops)
        if (o.src) {
          const p = confined(g.root, o.src.file);
          if (!names.has(p.toLowerCase())) {
            installPath(p);
            names.add(p.toLowerCase());
          }
        }
}
async function digest(file, step) {
  const hash = crypto.createHash('sha1');
  // Keep one read in flight while hashing the previous span. Reuse buffers
  // for large archives instead of allocating one for each 4 MiB read.
  const handle=await fs.promises.open(file,'r');
  let pending;
  try{
    const size=(await handle.stat()).size;
    const length=Math.min(4*1024**2,Math.max(1,size));
    let current=Buffer.allocUnsafe(length),next=size>length?Buffer.allocUnsafe(length):current;
    const read=buf=>handle.read(buf,0,buf.length,null).catch(error=>({error}));
    pending=read(current);
    while(true){
      const {bytesRead,error}=await pending;
      if(error)throw error;
      if(!bytesRead)break;
      if(next!==current)pending=read(next);
      hash.update(current.subarray(0,bytesRead));
      if(step)await step(bytesRead);
      if(next===current)pending=read(next);
      [current,next]=[next,current];
    }
  }finally{await pending;await handle.close();}
  return hash.digest('hex');
}
// Only a successful old-file pass under the same exclusive handles can
// authorize direct moves. Resume, overlap and cycle handling stay block-based.
const verifiedBy = new WeakMap();
async function verifyOld(g, jobs, step, guard) {
  for (const job of jobs) verifiedBy.delete(job);
  for (const j of jobs)
    for (const f of j.plan.files) {
      const p = confined(g.root, f.filename);
      // The pre-download audit is reusable only for the very same NTFS file under guard.
      const same=guard && f.checked && sameChunk(f.checked,plainExact(p));
      const actual=same?f.previous:await digest(p, (n) => step?.(n, j.d, f.filename));
      if(same)step?.(f.oldSize,j.d,f.filename);
      f.complete=false;
      if(actual===f.previous)continue;
      // A partial Steam update may have installed a whole target file already.
      // Only skip an exact target when no other operation needs its old bytes.
      if(actual===f.expected && f.size===f.oldSize && !j.plan.files.some(other=>
        other!==f && other.ops.some(o=>o.src?.file.toLowerCase()===f.filename.toLowerCase()))){
        f.complete=true;
        continue;
      }
      throw Object.assign(Error('原文件校验失败，请使用 Steam 验证游戏完整性'),
          {code:'ARK-4001',failedFile:path.win32.basename(f.filename)});
    }
  if (guard?.copyBatch) {
    guard.check();
    for (const job of jobs) verifiedBy.set(job,guard);
  }
}
function cacheFile(g, j, op) {
  return path.join(g.work, String(j.d.id), op.sha + '.chunk');
}
// Avoid retaining every BigIntStats field on large depots.
function stamp({dev,ino,size,mtimeNs,ctimeNs,birthtimeNs}) {
  return {dev,ino,size,mtimeNs,ctimeNs,birthtimeNs};
}
function sameChunk(a,b) {
  return a.dev===b.dev && a.ino===b.ino && a.size===b.size &&
    a.mtimeNs===b.mtimeNs && a.ctimeNs===b.ctimeNs && a.birthtimeNs===b.birthtimeNs;
}
// Only the download queue may skip a previously verified read. Writers
// always call cached() without a checkpoint and hash the bytes they consume.
function cacheHit(g,j,op,stamps){
  const file=cacheFile(g,j,op);
  if(stamps.index){
    if(!fs.existsSync(file))return false;
    const st=plainExact(file);
    if(st.size===BigInt(op.len) && stamps.index.get(op.sha,st)){
      stamps.set(op.sha,stamp(st));
      return true;
    }
  }
  return !!module.exports.cached(g,j,op,stamps);
}
function cached(g, j, op, stamps) {
  const ref=!stamps && j.refs?.get(op.sha);
  if(ref)return require('./reuse').read(g,j,op,ref);
  const p = cacheFile(g, j, op);
  if (!fs.existsSync(p)) return null;
  const st=plainExact(p);
  if (st.size !== BigInt(op.len)) return null;
  const b = fs.readFileSync(p);
  if (b.length!==op.len || sha(b)!==op.sha) return null;
  stamps?.set(op.sha,stamp(st));
  stamps?.index?.set(op.sha,st);
  return b;
}
// Read new arrivals back while later requests are in flight. Keep the
// synchronous small-file path for tiny blocks. A stamp only survives this
// download pass; the writer still checks the payload it actually consumes.
async function verifyStored(g,j,op,stamps) {
  if(op.len<65536)return !!cached(g,j,op,stamps);
  return !!(await readStored(g,j,op,stamps));
}
async function readStored(g,j,op,stamps) {
  const file=cacheFile(g,j,op);
  let h;
  try {
    const st=plainExact(file);
    if(st.size!==BigInt(op.len))return null;
    h=await fs.promises.open(file,'r');
    const bytes=await readAt(h,0,op.len);
    if(bytes.length!==op.len || sha(bytes)!==op.sha)return null;
    stamps?.set(op.sha,stamp(st));
    stamps?.index?.set(op.sha,st);
    return bytes;
  } catch(e) {
    if(e.code==='ENOENT')return null;
    throw e;
  } finally {await h?.close();}
}
function cacheReady(g,j,op,stamps) {
  const before=stamps.get(op.sha),file=cacheFile(g,j,op);
  if (before && fs.existsSync(file) && sameChunk(before,plainExact(file))) return true;
  return !!cached(g,j,op);
}
// Flush and rename outside the main event loop. Never expose partial data
// to a subsequent scan or allow writing game files before all flushes finish.
async function storeChunk(file,bytes,source) {
  // The game library may be on a different drive. Adopt only our own
  // completed, single-link Steam result. Keep the copy path for other cases.
  if(source && source.st.dev===source.volume){
    try {
      const h=await fs.promises.open(source.file,'r+');
      try {
        if(sameChunk(source.st,await h.stat({bigint:true}))){
          await h.sync();
          if(sameChunk(source.st,plainExact(source.file))){
            await fs.promises.rename(source.file,file);
            return true;
          }
        }
      } finally { await h.close(); }
    }catch(e){
      if(!['EXDEV','EPERM','EACCES','EBUSY','ENOENT','EEXIST'].includes(e.code))throw e;
    }
  }
  const temp=file+'.'+crypto.randomUUID()+'.tmp';
  const handle=await fs.promises.open(temp,'wx');
  try {
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally { await handle.close(); }
    await fs.promises.rename(temp,file);
  } catch(err) {
    await fs.promises.unlink(temp).catch(()=>{});
    throw err;
  }
}

// Rolling compressed bytes/s. A timer can expire samples even if a CDN stalls.
function downloadMeter(now=()=>performance.now()) {
  let start=now(), total=0;
  const samples=[];
  return (received=0,paused=false)=>{
    const at=now();
    if (paused) {
      samples.length=0;
      total=0;
      start=at;
      return 0;
    }
    if (received) {
      samples.push({at,received});
      total+=received;
    }
    while (samples.length && samples[0].at<=at-10000) total-=samples.shift().received;
    return total*1000/Math.min(10000,Math.max(1000,at-start));
  };
}

// Budget encrypted and decoded data, readback and one window of queued writes.
// Keep a small OS reserve under pressure without turning 1 GiB into one slot.
function transferCapacity(decoded,compressed,free=os.freemem()) {
  const MiB=2**20;
  const slot=Math.max(8*MiB,4*decoded+2*compressed+2*MiB);
  const budget=Math.min(free*0.18,free-256*MiB);
  return Math.max(1,Math.floor(budget/slot));
}

// Use verified network completions, not individual latency or local cache hits.
// Multiple workers may have waited for the very same initial server probe.
async function stagedBlock(g,op){
  // Read only the exact target range of a regular file under this app's
  // staging directory. Holes, short files and stale bytes are cache misses.
  if(!g.partial || !Number.isSafeInteger(op.offset) || op.offset<0)return;
  const file=confined(path.join(g.apps,'downloading','2399830'),op.file);
  let handle;
  try{
    if(!fs.existsSync(file))return;
    const expected=plainExact(file);
    if(expected.size<BigInt(op.offset+op.len))return;
    handle=await fs.promises.open(file,'r');
    if(!sameChunk(expected,await handle.stat({bigint:true})))return;
    const b=await readAt(handle,op.offset,op.len);
    if(b.length===op.len && sha(b)===op.sha)return b;
  }catch(e){
    if(!['ENOENT','EBUSY','EACCES','EPERM'].includes(e.code))throw e;
  }finally{await handle?.close()}
}
async function prefetch(g, jobs, fetch, step, gate, windowChanged = () => {}, options={}) {
  const manual=options.parallel || 0, now=options.now || (()=>performance.now());
  const receipts=[];
  // Within one independent transfer, give the next depot a modest head
  // start only after a clean run. Reapply its own memory limit immediately.
  let initial=8;
  for (const j of jobs) {
    folder(path.join(g.work, String(j.d.id)));
    const iter = j.downloads.values(), stamps = new Map();
    stamps.index=require('./resume').open(options.resumeDir,g,j,'chunks');
    let decoded=0,compressed=0;
    for(const op of j.downloads.values()){
      decoded=Math.max(decoded,op.len);
      compressed=Math.max(compressed,op.compressed||op.len);
    }
    const capacity=()=>transferCapacity(decoded,compressed);
    let clean=0;
    let target=manual || initial, limit=Math.min(target,capacity()), error;
    let lastLimit=0, plateau=0;
    let start=now(), count=0, retries=0, bytes=0, previous=0, declines=0;
    function sample(size,retried) {
      const time=now(), elapsed=time-start;
      clean=retried?0:clean+1;
      count++; bytes+=size;
      if (retried) retries++;
      // A clean first wave is enough to start ramping. Subsequent samples
      // need two waves to distinguish throughput from a burst of arrivals.
      const sampleSize=!lastLimit && !retries && elapsed<2000 ? limit : 2*limit;
      if (!manual && (retries>=Math.max(2,Math.ceil(limit/2)) || count>=Math.max(4,sampleSize) || (count>=2 && elapsed>=8000))) {
        const rate=bytes/Math.max(1,elapsed);
        const measured=elapsed>=250 && previous>0;
        declines=measured && rate<previous*0.8 ? declines+1 : 0;
        // Stop climbing once extra connections stop buying throughput. Probe
        // again periodically so a temporary bottleneck doesn't pin the window.
        if(measured && limit>lastLimit && rate<previous*1.06) plateau=3;
        lastLimit=limit;
        if (retries>=2 && retries*4>=count) {
          target=Math.max(1,Math.floor(limit/2));
          declines=0;
        } else if (declines>=2) {
          target=Math.max(1,Math.floor(limit*0.8));
          plateau=2;
          declines=0;
        } else if (plateau>0) {
          plateau--;
        } else if (!retries && !declines) {
          // Probe upward even when successful chunks take several seconds.
          target=limit+Math.max(1,Math.ceil(limit/2));
        }
        previous=elapsed>=250 ? rate : 0;
        start=time;count=0;bytes=0;retries=0;
      }
      limit=Math.min(target,capacity());
    }
    let writing=0;
    async function transfer(op,pump) {
      await gate();
      if (error) return;
      step(0,j.d,op.file);
      let received=0;
      if (!cacheHit(g,j,op,stamps)) {
        let retried=false;
        const request=()=>fetch(j.d,op.sha,op.len,()=>{retried=true;},op.compressed);
        const local=g.partial && !j.stageInspected && await stagedBlock(g,op);
        let buf=local || await request();
        if(buf?.length!==op.len || sha(buf)!==op.sha){
          await gate();
          if(error)return;
          retried=true;
          buf=await request();
          check(buf?.length===op.len && sha(buf)===op.sha,'下载块校验失败');
        }
        if(!local){
          received=op.compressed;
          sample(received,retried);
        }else options.onStage?.(op.len);
        // Network slots are independent of queued flushes. Apply disk backpressure
        // at one window of pending writes and await every write on cancellation.
        writing++;
        try {
          pump();
          const store=options.storeChunk || storeChunk,file=cacheFile(g,j,op);
          await store(file,buf);
          if(!await verifyStored(g,j,op,stamps)){
            check(sha(buf)===op.sha,'下载缓存损坏');
            await store(file,buf);
            check(await verifyStored(g,j,op,stamps),'下载缓存损坏');
          }
        } finally { writing--; }
      }
      step(op.compressed,j.d,op.file,received);
    }
    await new Promise(resolve => {
      let active=0, exhausted=false, last=0;
      function pump() {
        while (!error && !exhausted && active-writing<limit && writing<=limit) {
          const item=iter.next();
          if (item.done) { exhausted=true; break; }
          if (last!==limit) { last=limit; windowChanged(limit); }
          active++;
          transfer(item.value,pump).catch(e=>{ error ??= e; }).finally(()=>{
            active--;
            pump();
          });
        }
        if (!active) resolve();
      }
      pump();
    });
    stamps.index?.flush();
    if (error) throw error;
    if(!manual && j.downloads.size)
      initial=clean>=32 && !declines ? Math.max(8,Math.min(16,limit)) : 8;
    delete stamps.index;
    receipts.push({j,stamps});
  }
  // Later DLC downloads can take hours. Check every depot at handoff,
  // using the recorded file identity to avoid reading intact chunks again.
  let inspected=0;
  for (const {j,stamps} of receipts) {
    for (const op of j.downloads.values()) {
      if (++inspected % 64 === 0) {
        await new Promise(resolve=>setImmediate(resolve));
        await gate();
      }
      check(cacheReady(g,j,op,stamps), '下载缓存损坏');
    }
  }
}
function cacheSize(g, jobs) {
  let bytes = 0;
  for (const j of jobs)
    for (const o of j.downloads.values()) {
      const p = cacheFile(g, j, o);
      if (fs.existsSync(p) && plain(p).size === o.len) bytes += o.len;
    }
  return bytes;
}
async function readAt(handle, offset, len) {
  const buf = Buffer.allocUnsafe(len);
  let n = 0;
  while (n < len) {
    const { bytesRead } = await handle.read(buf, n, len - n, offset + n);
    if (!bytesRead) break;
    n += bytesRead;
  }
  return buf.subarray(0, n);
}
// Verified normal jobs can defer a flush until either the ordinary write
// window or the recovery-copy budget is full. Replay keeps its original limit.
function flushDue(dirty, protectedBytes, elapsed, verified, free) {
  const MiB=2**20;
  if(dirty<64*MiB)return false;
  if(!verified || protectedBytes>=64*MiB || elapsed>=5000 || dirty>=GiB)return true;
  // Under memory pressure Windows can stall the copy itself for seconds
  // before the larger flush window is reached. Drain smaller batches early.
  return (free??os.freemem())<2*GiB;
}
// A resumed pass checks destinations first. A missing source can only be
// replaced by a verified matching block from an authorized Steam session.
async function writeJob(g, j, fetch, step, recover, guard, shared, remaining = diskMargin(j.counts)) {
  let owned, stash;
  const writer = guard || await guardFiles(g, [j]);
  const direct = !recover && verifiedBy.get(j) === writer;
  verifiedBy.delete(j);
  const handles = new Map(), prepared = new Map();
  const get = async (name) => {
    const file = confined(g.root, name),
      key = file.toLowerCase();
    if (!handles.has(key)) {
      installPath(file);
      handles.set(key, await fs.promises.open(file, 'r'));
    }
    return handles.get(key);
  };
  try {
    const { steps, spill } = scratch.arrange(j.plan, j.ramLimit);
    const disk = shared || (owned = scratch.open(g, spill,remaining));
    stash = scratch.liveStore(g,disk,remaining,Date.now,j.ramPeak);
    check(!spill || disk.capacity >= spill, '临时缓存预留空间不足，请重新检测。', 'ARK-2003');
    for (const f of j.plan.files) {
      const h = await get(f.filename);
      if ((await h.stat()).size < f.size) await writer.truncate(f.filename, f.size);
    }
    const journal=g.durable ? require('./recovery').journal(g,j) : null;
    let dirty = 0, last = Date.now(), flushed = last, protectedBytes = 0;
    async function checkpoint(bytes, protectedBlock = false) {
      dirty += bytes;
      if (protectedBlock) protectedBytes+=bytes;
      if (flushDue(dirty,protectedBytes,Date.now()-flushed,direct)) {
        await writer.sync();
        journal?.synced();
        dirty = 0;
        protectedBytes = 0;
        flushed = Date.now();
      }
      if (Date.now() - last > 5000) {
        if (g.file) checkIdle(g);
        writer.check();
        last = Date.now();
      }
    }
    const complete = new Set(j.plan.files.filter(f=>f.complete).map(f=>f.filename.toLowerCase()));
    async function protect(op) {
      const b=await readAt(await get(op.src.file),op.src.offset,op.len);
      if (b.length!==op.len || sha(b)!==op.sha) return null;
      await journal?.protect(op,b);
      return b;
    }
    // Later cycle sources are still intact by construction. Keep their
    // original stash lifetimes and wait for durability before each overwrite.
    function prepareCycles(index,file) {
      let bytes=0;
      for(let i=index;i<Math.min(steps.length,index+32)&&prepared.size<4;i++){
        const {stash,op}=steps[i];
        if(!stash)continue;
        bytes+=op.len;
        if(op.file!==file || op.src.file.toLowerCase()!==file || bytes>4*1024**2)break;
        prepared.set(op,protect(op).then(data=>({data}),error=>({error})));
      }
    }
    const ahead=new Map(), smallBlock=256*1024;
    // Amortize worker acknowledgements for long runs of Steam-sized blocks.
    // Short runs, low memory, recovery and dependency barriers stay conservative.
    const batchSizeAt=i=>{
      const a=steps[i],b=steps[i+1],c=steps[i+2];
      const adjacent=(x,y)=>y && !y.stash && y.op.type==='download' &&
        x.op.file===y.op.file && x.op.offset+x.op.len===y.op.offset;
      return adjacent(a,b) && adjacent(b,c) ? 1024**2 : smallBlock;
    };
    function readCached(op){
      if(!ahead.has(op))return cached(g,j,op);
      const bytes=ahead.get(op);
      ahead.delete(op);
      return bytes;
    }
    const canMove = ({op:o,stash,fromStash}) => !stash && !fromStash && o.type==='move' &&
      o.src.file.toLowerCase()===o.file && o.src.len===o.len && Math.abs(o.src.offset-o.offset)>=o.len;
    for (let index=0;index<steps.length;index++) {
      const s=steps[index],o=s.op;
      if(complete.has(o.file)){
        if(!s.stash)step(o.len,j.d,o.file);
        continue;
      }
      if (s.stash) {
        if(direct && journal && !prepared.size){
          prepareCycles(index,o.file);
          // Parallel reads can finish out of order. A failed journal in this
          // group must stop its first overwrite, even if another read won.
          const group=await Promise.all(prepared.values());
          const failed=group.find(r=>r.error);
          if(failed)throw failed.error;
        }
        const result=await prepared.get(o);
        prepared.delete(o);
        if(result?.error)throw result.error;
        const b=result ? result.data : await protect(o);
        if(b)stash.put(s,b);
        await checkpoint(0);
        continue;
      }
      if (direct && canMove(s)) {
        const group=[o];
        let bytes=o.len;
        while(group.length<16 && index+1<steps.length){
          const next=steps[index+1];
          if(next.op.file!==o.file || !canMove(next) || bytes+next.op.len>16*1024**2)break;
          group.push(next.op);
          bytes+=next.op.len;
          index++;
        }
        await checkpoint(0);
        await writer.copyBatch(o.file,group);
        await checkpoint(bytes);
        step(bytes,j.d,o.file);
        continue;
      }
      const h = await get(o.file);
      const overlap=o.src && o.src.file.toLowerCase()===o.file.toLowerCase() &&
        Math.abs(o.src.offset-o.offset)<o.len;
      if (recover && sha(await readAt(h, o.offset, o.len)) === o.sha) {
        stash.drop(o);
        journal?.retire(o,s.fromStash||overlap);
        await checkpoint(0);
        step(o.len, j.d, o.file);
        continue;
      }
      let b;
      if (o.type === 'download') {
        b=readCached(o);
      }
      else if (s.fromStash) b = stash.take(o);
      else {
        b = await readAt(await get(o.src.file), o.src.offset, o.len);
        if (b.length !== o.len || sha(b) !== o.sha) b = null;
      }
      // cached() and disk.take() already verified their data. In-memory
      // cycle buffers are private and were verified when stashed.
      if (!b) {
        b = ((s.fromStash||overlap) && journal?.read(o)) || cached(g,j,o) || await fetch(j.d,o.sha);
        check(b.length === o.len && sha(b) === o.sha, '修复数据校验失败');
      }
      await checkpoint(0);
      if(overlap&&!s.fromStash)await journal?.protect(o,b);
      // One header and acknowledgement per adjacent run. Stream the buffers
      // without copying them to a second, concatenated Node allocation.
      let payload=b,bytes=b.length;
      const maxBlock=direct && o.type==='download'?batchSizeAt(index):smallBlock;
      if(direct && o.type==='download' && b.length<=maxBlock && os.freemem()>=512*1024**2){
        while(index+1<steps.length && (!Array.isArray(payload)||payload.length<16)){
          const {op,stash}=steps[index+1];
          if(stash || op.type!=='download' || op.len>maxBlock || op.file!==o.file ||
             op.offset!==o.offset+bytes || bytes+op.len>4*1024**2)break;
          const block=readCached(op);
          if(!block)break;
          if(payload===b)payload=[b];
          payload.push(block);bytes+=block.length;index++;
        }
      }
      // Read at most one more contiguous run while the worker drains this
      // request. Keep per-chunk hashes and never prefetch across a barrier.
      const next=steps[index+1];
      // A changed memory budget or a cache miss may shorten this run.
      // Release unused read-ahead before starting another bounded batch.
      ahead.clear();
      const pending=[writer.write(o.file,o.offset,payload)];
      try {
        if(direct && next && !next.stash && next.op.type==='download' &&
           next.op.file===o.file && next.op.len<=4*1024**2){
          let offset=next.op.offset;
          const aheadLimit=batchSizeAt(index+1);
          const slots=next.op.len>aheadLimit || os.freemem()<512*1024**2?1:16;
          for(let i=index+1;i<steps.length && i<=index+slots;i++){
            const {op,stash}=steps[i];
            if(stash || op.file!==o.file || op.type!=='download' ||
              op.offset!==offset || (i>index+1 && op.len>aheadLimit) || offset-next.op.offset+op.len>4*1024**2)break;
            if(op.len>smallBlock && !j.refs?.has(op.sha)){
              pending.push(readStored(g,j,op).then(data=>{if(data)ahead.set(op,data);}));
            }else{
              const data=cached(g,j,op);
              if(!data)break;
              ahead.set(op,data);
            }
            offset+=op.len;
          }
        }
      } finally {
        const failure=(await Promise.allSettled(pending)).find(r=>r.status==='rejected');
        if(failure)throw failure.reason;
      }
      journal?.retire(o,s.fromStash||overlap);
      await checkpoint(bytes,s.fromStash||overlap);
      step(bytes, j.d, o.file);
    }
    // A crash can damage even a region that was originally marked "keep".
    if (recover) for (const f of j.plan.files) {
      const h = await get(f.filename);
      for (const o of f.ops) if (o.type === 'keep') {
        await checkpoint(0);
        if (sha(await readAt(h, o.offset, o.len)) === o.sha) continue;
        const b = cached(g,j,o) || await fetch(j.d, o.sha);
        check(b.length === o.len && sha(b) === o.sha, '修复数据校验失败');
        await writer.write(f.filename, o.offset, b);
        await checkpoint(b.length);
      }
    }
    for (const f of j.plan.files) {
      if ((await (await get(f.filename)).stat()).size !== f.size) await writer.truncate(f.filename, f.size);
    }
    await writer.sync();
    journal?.synced();
    writer.check();
  } finally {
    await Promise.all(prepared.values());
    try { await Promise.all([...handles.values()].map(h => h.close())); }
    finally {
      try { try { stash?.close(); } finally { owned?.close(); } }
      finally { if (!guard) await writer.close(); }
    }
  }
}
async function verifyNew(g, jobs, step, resumeDir) {
  for (const j of jobs) {
    const index=resumeDir && j.plan.files.length ? require('./resume').installed(resumeDir,g,j,true):null;
    for (const f of j.plan.files) {
      const p = confined(g.root, f.filename);
      const before=index && plainExact(p);
      check(
        installPath(p).size === f.size && (await digest(p, (n) => step(n, j.d, f.filename))) === f.expected,
        '新版本校验失败，未提交安装记录','ARK-4001',
      );
      if(index && sameChunk(before,plainExact(p)))index.set(f.filename,before,f.expected);
    }
    j.verifiedInstall=index;
  }
}
function buildRecord(g, jobs) {
  let t = g.text;
  if(g.partial){
    const local=require('./local');
    check(local.matchesStaged(g,jobs.map(j=>j.d)),'Steam 暂存目标与公开版本不一致，请先在 Steam 同步。','ARK-3206');
    t=t.replace(local.stagedSection,'');
  }
  let total = g.size;
  const changes = new Map(jobs.map(j => [j.d.id,j]));
  for (const { d, size } of jobs) total += size - d.size;
  // Scope edits to the same section as parse(). Steam can reorder the fields.
  t = t.replace(/"InstalledDepots"\s*\{(?:[^{}]|\{[^{}]*\})*\}/i, section =>
    section.replace(/"(\d+)"\s*\{[^{}]*\}/g, (block,id) => {
      const job = changes.get(Number(id));
      if (!job) return block;
      const fields = [...block.matchAll(/("(manifest|size)"\s*")(\d+)"/gi)];
      check(fields.length === 2 && new Set(fields.map(f=>f[2].toLowerCase())).size === 2 &&
        fields.every(f=>f[2].toLowerCase()==='manifest' ? f[3]===job.d.old : Number(f[3])===job.d.size),
        '无法更新内容库记录');
      return block.replace(/("(manifest|size)"\s*")\d+"/gi, (_,head,key) =>
        head + (key.toLowerCase()==='manifest' ? job.d.target : job.size) + '"');
    }));
  for (const [key, value] of Object.entries({
    buildid: g.target,
    TargetBuildID: g.target,
    StateFlags: 4,
    SizeOnDisk: total,
    LastUpdated: Math.floor(Date.now() / 1000),
    ScheduledAutoUpdate: 0,
    BytesToDownload: 0,
    BytesDownloaded: 0,
    BytesToStage: 0,
    BytesStaged: 0,
    SingleFileUpdateMode: 0,
    UpdateResult: 0,
  })) {
    t = t.replace(new RegExp('("' + key + '"\\s+")[^"]*"', 'i'), (_, head) => head + value + '"');
  }
  const parsed = parse(t);
  check(
    parsed.build === g.target &&
      parsed.flags === 4 &&
      !parsed.stage &&
      !parsed.network &&
      parsed.size === total &&
      parsed.depots.length === g.depots.length,
    '无法生成 Steam 安装记录',
  );
  for (const j of jobs)
    check(
      parsed.depots.some((d) => d.id === j.d.id && d.old === j.d.target && d.size === j.size),
      '无法更新内容库记录',
    );
  return t;
}
function checkIdle(g) {
  const proc = require('./local').running();
  check(!proc.steam && !proc.game, '请完全退出 Steam 和 ARK 后继续');
  plain(g.file);
  check(fs.readFileSync(g.file, 'utf8') === g.text, 'Steam 安装记录已变更，请重新检测');
}
function fileHash(p) {
  plain(p);
  const fd = fs.openSync(p, 'r');
  try {
    const hash = crypto.createHash('sha256'), block = Buffer.alloc(1024 ** 2);
    let n;
    while ((n = fs.readSync(fd, block))) hash.update(block.subarray(0, n));
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}
function preserveMarkers(g, jobs) {
  jobs=jobs.filter(j=>j.d.marker);
  if (!jobs.length) return;
  const saved = path.join(g.work, 'steam-backup');
  folder(saved);
  for (const j of jobs) {
    const p = path.join(g.apps, 'downloading', j.d.marker),
      to = path.join(saved, j.d.marker);
    plain(p);
    if (!fs.existsSync(to)) {
      const tmp = to + '.' + crypto.randomUUID() + '.tmp';
      fs.copyFileSync(p, tmp, fs.constants.COPYFILE_EXCL);
      try {
        const fd = fs.openSync(tmp, 'r+');
        try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        check(fileHash(p) === fileHash(tmp), '差分清单备份校验失败');
        fs.renameSync(tmp, to);
      } catch (e) { fs.unlinkSync(tmp); throw e; }
    }
    check(fileHash(p) === fileHash(to), '差分清单备份校验失败');
  }
}
function commit(g, jobs, text, guard) {
  checkIdle(g);
  preserveMarkers(g, jobs);
  checkIdle(g);
  guard.check();
  // This atomic replacement is the only commit point. Until it succeeds
  // Steam's original markers remain in place and the same plan can resume.
  atomic(g.file, Buffer.from(text));
}
async function finishCleanup(steps) {
  let complete = true;
  for (const step of steps) {
    try { await step(); } catch { complete = false; }
  }
  return complete;
}
function cleanup(g, jobs) {
  let failed = false;
  for (const {d} of jobs) try {
    if (!d.marker) continue;
    const p = path.join(g.apps, 'downloading', d.marker);
    const backup = path.join(g.work, 'steam-backup', d.marker);
    if (fs.existsSync(backup) && fs.existsSync(p) && fileHash(p) === fileHash(backup)) fs.unlinkSync(p);
  } catch { failed = true; }
  for (const j of jobs)
    for (const ops of [j.downloads.values(),j.written||[]]) for(const o of ops) try {
      const p = cacheFile(g, j, o);
      if (fs.existsSync(p)) {
        plain(p);
        fs.unlinkSync(p);
      }
    } catch { failed = true; }
  check(!failed,'安装已完成，部分临时缓存保留在游戏库。','ARK-5001');
}
module.exports = {
  repairSources:require("./repair").repairSources, transferCapacity, storeChunk, sameChunk, cacheFile, verifyStored, cacheReady, cacheHit, space, identityOf, finishCleanup, validatePlan, checkRecovery,
  preserveMarkers,
  digest,
  cached,
  guardFiles,
  makeJob,
  localPlan,
  checkRemote,
  summarize,
  validateSource,
  verifyOld,
  prefetch,
  downloadMeter,
  cacheSize,
  flushDue,
  writeJob,
  verifyNew,
  buildRecord,
  commit,
  checkIdle,
  cleanup,
};
