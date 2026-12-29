'use strict';
// No login material passes through this transport. Steam resolves its own
// session and CDN. All commands are fixed, with numeric IDs and manifest SHA-1s.
const fs=require('node:fs'), path=require('node:path');
const {randomUUID}=require('node:crypto');
const run=require('node:util').promisify(require('node:child_process').execFile);
const {setTimeout:delay}=require('node:timers/promises');
const L=require('./local'), E=require('./engine'), P=require('./plan');
const {publicPlan}=require('./manifest-check');
const {openProducts}=require('./steam-catalog');
const {check}=L;
function problem(code) {
  const messages={
    3301:'Steam 版本缓存或内容清单不完整。请让 Steam 同步后重新检测，或切换独立下载。',
    3302:'请登录 Steam 桌面客户端并退出游戏，再重新检测。也可切换独立下载。',
    3303:'Steam 已开始暂存或安装记录已变化。请检查下载页并重新检测。',
    3304:'Steam 未返回可验证的数据块。缓存已保留，请检查下载页或切换独立下载。',
    3305:'请先保存其他游戏并从托盘退出 Steam，然后重新检测。已下载的数据会保留。',
    3306:'未能确认本机 Steam 客户端，请使用独立下载。',
    3307:'写入已暂停。请保持 Steam 关闭并切换独立下载，重新检测以补齐修复块。',
    3308:'恢复记录与当前清单不匹配。已保留缓存，请使用 Steam 验证安装。',
  };
  return Object.assign(Error(messages[code]),{code:'ARK-'+code});
}
function targets(g) {
  let db;
  try {
    db=openProducts(g.steam);
    const apps=Object.create(null);
    for(const id of new Set([L.APP,...g.depots.map(d=>d.owner)]))
      apps[id]={appinfo:db.get(id)};
    // InstalledDepots is the entire scope, regardless of map name or account.
    return publicPlan(g,apps);
  } catch { throw problem(3301); }
  finally { db?.close(); }
}
// A single optional map can be queued while every installed depot is current.
// This classification is for display only. It must never authorize a patch.
function optionalDlc(g,catalog){
  if(![1044,1052,1556].includes(g.flags) || g.interrupted || g.missingExe ||
     g.branch!=='public' || g.pending || g.target!==g.build || !g.text) return;
  const staged=/"StagedDepots"\s*\{\s*"(\d+)"\s*\{([^{}]*)\}\s*\}/i.exec(g.text);
  const transfer=/"DlcDownloads"\s*\{\s*"(\d+)"\s*\{([^{}]*)\}\s*\}/i.exec(g.text);
  if(!staged || !transfer)return;
  const id=Number(staged[1]),owner=Number(transfer[1]);
  if(owner===L.APP || !catalog.some(d=>d.id===id && d.owner===owner) ||
     g.depots.some(d=>d.id===id || d.owner===owner))return;
  const field=(s,key)=>s.match(new RegExp('"'+key+'"\\s+"(\\d+)"','i'))?.[1];
  const manifest=field(staged[2],'manifest');
  const done=Number(field(transfer[2],'BytesDownloaded'));
  if(!manifest || !/^[1-9]\d{0,19}$/.test(manifest) || BigInt(manifest)>0xffffffffffffffffn ||
     field(staged[2],'dlcappid')!==transfer[1] || Number(field(staged[2],'size'))!==g.stage ||
     Number(field(transfer[2],'BytesToDownload'))!==g.network || Number(field(g.text,'BytesDownloaded'))!==done ||
     ![g.stage,g.network,g.stagedBytes,done].every(Number.isSafeInteger) || g.network<=0 || g.stage<=0 ||
     done>g.network || g.stagedBytes>g.stage || g.stagedBytes<0)return;
  try{
    const {build,changed}=module.exports.targets(g);
    if(build===g.build && !changed.length)return {id,remaining:g.network-done};
  }catch{
    // No reliable public target. Keep the normal installation checks.
  }
}
function load(g,id,gid){
  try {
    const file=path.join(g.steam,'depotcache',id+'_'+gid+'.manifest');
    L.plain(file);
    const m=P.loadManifest(file);
    if(+m.depot_id!==id || String(m.gid_manifest)!==gid || m.filenames_encrypted)throw problem(3301);
    return m;
  } catch {throw problem(3301);}
}
function stable(g){
  L.plain(g.file);
  if(fs.readFileSync(g.file,'utf8')!==g.text)throw problem(3303);
  const stage=path.join(g.apps,'downloading',String(L.APP));
  if(fs.existsSync(stage)){
    L.plain(stage,true);
    if(fs.readdirSync(stage).length)throw problem(3303);
  }
}
function snapshot(g,plan){
  stable(g);
  const {build,changed}=module.exports.targets(g);
  if(build!==g.target || changed.length!==plan.jobs.filter(j=>j.d.old!==j.d.target).length ||
    !plan.jobs.every(j=>j.d.old===j.d.target || changed.some(d=>d.id===j.d.id&&d.target===j.d.target)))throw problem(3303);
}
// A locked+missing flag alone does not identify a damaged file. For an
// untouched transfer, reconcile against all installed Steam manifests. Missing
// files that still belong to a changed depot become ordinary verified additions.
// Resume replays only the selected manifest names, never paths from the journal.
function repairSelection(g){
  const marker=path.join(g.work,'started.json');
  if(!fs.existsSync(marker))return null;
  try{
    if(L.plain(marker).size>16*1024**2)throw problem(3308);
    const rows=JSON.parse(fs.readFileSync(marker,'utf8'));
    return new Map(rows.filter(r=>Array.isArray(r[5]) || (r[3] && r[1]===r[2]))
      .map(r=>[r[0],new Set(r[5]||[])]));
  }catch{throw problem(3308);}
}
function repairJob(g,d,prev,dest,selection){
  const old=prev.files.filter(f=>!(f.flags&64)).map(P.fileForPatch);
  const current=new Map(dest.files.filter(f=>!(f.flags&64)).map(f=>[f.filename,P.fileForPatch(f)]));
  const restored=[],suspect=new Set();
  for(const f of old){
    const next=current.get(f.filename);
    if(!next)continue;
    const file=L.confined(g.root,f.filename);
    const stat=selection?null:fs.lstatSync(file,{throwIfNoEntry:false});
    if(selection ? selection.get(d.id)?.has(f.filename) : !stat){
      restored.push(f.filename);
    }else if(stat && stat.size!==f.size){
      if(f.size===0 && next.size===0)inspectFile(g,{name:f.filename,size:0,hash:f.sha_content});
      suspect.add(f.filename);
    }
  }
  const added=new Set(restored);
  const job=E.makeJob(d,{...prev,files:prev.files.filter(f=>!added.has(f.filename))},dest);
  // Never turn a missing file into a rename or a deletion.
  const additions=new Set(job.layout.filter(r=>r.kind==='added').map(r=>r.to));
  if(restored.some(n=>!additions.has(n)))throw problem(3308);
  job.restored=restored;
  job.suspect=suspect;
  job.sourceHash=P.fingerprint(prev);
  return job;
}
function inspectFile(g,f){
  const file=L.confined(g.root,f.name);
  if(!fs.lstatSync(file,{throwIfNoEntry:false}) || L.installPath(file).size!==f.size || !/^[a-f0-9]{40}$/.test(f.hash))
    throw Object.assign(Error('原文件校验失败，请使用 Steam 验证游戏完整性'),{code:'ARK-4001',failedFile:path.win32.basename(f.name)});
  return file;
}
async function verifyUnchanged(g,plan,step,gate){
  for(const f of plan.audit){
    await gate();
    const file=inspectFile(g,f),stamp=L.plainExact(file);
    const actual=await E.digest(file,async n=>{step(n,f.d,f.name);await gate();});
    if(actual!==f.hash || !E.sameChunk(stamp,L.plainExact(file)))throw Object.assign(Error('原文件校验失败，请使用 Steam 验证游戏完整性'),
      {code:'ARK-4001',failedFile:path.win32.basename(f.name)});
    (plan.audited??=new Map()).set(f.name,stamp);
  }
}
function discover(g){
  const {build,changed}=module.exports.targets(g);
  const mismatch=build===g.build || (g.pending && g.target!==g.build && g.target!==build);
  if(BigInt(build)<BigInt(g.build) || (mismatch && changed.length &&
    (!g.emptyTransfer || (g.pending && BigInt(g.target)>BigInt(build)))))throw problem(3301);
  const next={...g,target:build,work:path.join(path.dirname(g.work),g.build+'-'+build)};
  E.checkRecovery(next);
  if(build===g.build && !changed.length && !g.pending && g.flags===4 && !g.interrupted && !g.missingExe)return {current:true};
  const restoreOnly=!changed.length && build===g.build && g.emptyTransfer && !!(g.flags&(32|128) || g.missingExe);
  if(!changed.length && !restoreOnly){
    if(!g.interrupted && !g.missingExe && g.emptyTransfer && !(g.flags&(16|32|128|1024))){
      stable(g);return {current:true,syncRecord:true};
    }
    throw problem(3301);
  }
  if(mismatch)next.reconcile=true;
  if(!g.emptyTransfer)throw problem(3303);
  stable(g);
  const audit=[],selection=repairSelection(next);
  const jobs=changed.map(d=>{
    const prev=load(g,d.id,d.old), dest=load(g,d.id,d.target);
    if(prev.files.reduce((n,f)=>n+((f.flags&64)?0:f.size),0)!==d.size ||
       !dest.files.some(f=>!(f.flags&64)&&f.size>0))throw problem(3301);
    const marker='depot_'+d.id+'_'+d.old+'_'+d.target+'.delta';
    if(fs.existsSync(path.join(g.apps,'downloading',marker)))d.marker=marker;
    return repairJob(g,d,prev,dest,selection);
  });
  const witnesses=[];
  // A missing file does not explain away other corruption. Classify all
  // unchanged depots before deciding whether a repair plan is needed.
  const pending=[];
  const missingFlag=!!(g.flags&(32|128) || g.missingExe);
  if(missingFlag || jobs.some(j=>j.layout.length)){
    for(const d of g.depots)if(!jobs.some(j=>j.d.id===d.id)){
      const m=load(g,d.id,d.old);
      if(missingFlag){
        const files=m.files.filter(f=>!(f.flags&64)).map(P.fileForPatch);
        if(files.reduce((n,f)=>n+f.size,0)!==d.size)throw problem(3301);
        const same={...d,target:d.old};
        const extra=repairJob(g,same,m,m,selection);
        pending.push({d,m,files,extra});
      }else pending.push({d,m});
    }
  }
  const mixed=(g.flags&32) && (jobs.some(j=>j.restored.length) || pending.some(p=>p.extra?.restored.length));
  for(const {d,m,files,extra} of pending){
    // Preserve the job/witness split of interrupted writes, including 0.9.2.
    if(extra && (selection ? selection.has(d.id) :
      mixed || (g.flags&128) || extra.restored.length || extra.suspect.size)){
      jobs.push(extra);continue;
    }
    for(const f of files||[])audit.push({name:f.filename,hash:f.sha_content,size:f.size,d});
    witnesses.push({d:{...d,target:d.old},targetHash:P.fingerprint(m),
      ownership:m.files.filter(f=>!(f.flags&64)).map(f=>f.filename.toLowerCase())});
  }
  E.validatePlan(next,jobs,witnesses);
  for(const f of audit)inspectFile(next,f);
  if(g.missingExe && !g.interrupted && !jobs.some(j=>j.restored?.some(n=>/^ShooterGame[\\/]Binaries[\\/]Win64[\\/]ArkAscended\.exe$/i.test(n))))
    throw problem(3308);
  const totals=E.summarize(jobs);
  if(!jobs.length)throw problem(3301);
  for(const {d} of jobs)if(d.marker&&!fs.existsSync(path.join(next.work,'steam-backup',d.marker)))
    totals.reserve+=L.plain(path.join(g.apps,'downloading',d.marker)).size;
  return {g:next,plan:{jobs,witnesses,totals,audit}};
}
const clientExe=g=>path.join(g.steam,'steam.exe');
async function authenticateBinary(g){
  const exe=clientExe(g);
  L.plain(exe);
  try{
    await run(L.system('WindowsPowerShell\\v1.0\\powershell'),['-NoProfile','-NonInteractive','-Command',[
      "$ErrorActionPreference='Stop'",
      '$env:PSModulePath=$PSHOME+"\\Modules"',
      '$s=Get-AuthenticodeSignature -LiteralPath $env:ARK_CLIENT',
      'if($s.Status -ne "Valid" -or $s.SignerCertificate.GetNameInfo("SimpleName",$false) -notmatch "^Valve (Corp\\.?|Corporation)$"){exit 1}',
      '$p=@(Get-Process -Name steam)',
      'if($p.Count -ne 1 -or $p[0].Path -ne $env:ARK_CLIENT){exit 1}',
    ].join('\n')],{windowsHide:true,timeout:20000,env:{...process.env,ARK_CLIENT:exe}});
  }catch{throw problem(3306);}
}
async function invoke(g,args){
  try{ await run(clientExe(g),args,{cwd:g.steam,windowsHide:true,timeout:15000,maxBuffer:65536}); }
  catch {throw problem(3304);}
}
function command(g,d,batch){
  check(Number.isSafeInteger(d.id)&&d.id>0&&g.depots.some(x=>x.id===d.id)&&
    batch.length>0&&batch.length<=36,'Invalid depot');
  const args=['-ifrunning','-silent','-url','steam://'];
  for(const op of batch){
    check(/^[0-9a-f]{40}$/.test(op.sha),'Invalid chunk');
    args.push('+download_chunk',String(L.APP),String(d.id),op.sha);
  }
  return args;
}
async function shutdown(g, gate){
  if(!L.running().steam)return;
  if(L.running().game||!L.canShutdown())throw problem(3305);
  await authenticateBinary(g);
  await gate();
  stable(g);
  if(!L.canShutdown())throw problem(3305);
  await invoke(g,['-shutdown']);
  for(let i=0;i<55;i++){
    await delay(1000);await gate();
    if(!L.running().steam){await delay(1250);return;}
  }
  throw problem(3305);
}
// Keep a bounded set of in-flight files. Preserve pre-existing Steam files,
// and retry only stable, invalid outputs. Never clear content/.
async function download(g,jobs,step,gate,show,options={}){
  // Validate all depots together, after the last deferred batch. A previously
  // completed cache file may have changed during a long DLC download.
  const receipts=new Map(jobs.map(j=>[j.d.id,new Map()]));
  const started=await transfer(g,jobs,step,gate,show,options,receipts);
  for(let pass=0;pass<2;pass++){
    const repair=[];
    let checked=0,missing=0;
    await gate();
    for(const j of jobs){
      const downloads=new Map(),stamps=receipts.get(j.d.id);
      for(const op of j.downloads.values()){
        if(++checked%64===0){await delay(0);await gate();}
        if(E.cacheReady(g,j,op,stamps))continue;
        if(!started || pass || ++missing>36)throw problem(3304);
        downloads.set(op.sha,op);
      }
      if(downloads.size)repair.push({...j,downloads});
    }
    if(!repair.length)return;
    options.report?.('invalid');
    options.onRetry?.(true);
    // Replacement network traffic counts toward speed, not progress.
    await transfer(g,repair,(_,d,file,n)=>step(0,d,file,n),gate,show,options,receipts);
    options.onRetry?.(false);
  }
}
async function transfer(g,jobs,step,waitForResume,show,options,receipts){
  const {send=invoke,authenticate=authenticateBinary,now:clock=()=>performance.now(),sleep=delay}=options;
  // Exclude time spent in the pause gate from both delivery and stability
  // timers. A dispatch may also finish asynchronously while paused.
  let excluded=0,waiting;
  const now=()=>(waiting??clock())-excluded;
  async function gate(){
    waiting=clock();
    try{await waitForResume();}
    finally{excluded+=clock()-waiting;waiting=undefined;}
  }
  const dir=path.join(g.steam,'steamapps','content');
  L.plain(path.dirname(dir),true);
  if(fs.existsSync(dir))L.plain(dir,true);
  let started=false,checked=0,verified=0;
  const retrying=new Set();
  const maxOutstanding=36,firstPass=3,extraPass=2;
  const queue=jobs.map(job=>({job,tail:false}));
  for(const {job:j,tail} of queue){
    const missing=new Map();
    if(tail){
      options.report?.('tail');
      // Let slow Steam writes settle. Keep cancellation responsive.
      for(let i=0;i<8;i++){await gate();await sleep(250);}
    }
    const cacheDir=path.join(g.work,String(j.d.id));
    L.folder(cacheDir);
    const volume=L.plainExact(cacheDir,true).dev,stamps=receipts.get(j.d.id);
    stamps.index=require('./resume').open(options.resumeDir,g,j,'chunks');
    // Stream the cache scan so the first missing block starts the network
    // immediately. Never allocate one outstanding request per manifest chunk.
    const pending=j.downloads.values(),active=new Map(),writes=new Set();
    let exhausted=false,writeFailure,dispatch;
    const displaced=new Map();
    // Restore a pre-existing file without replacing a racing Steam result.
    // On a sharing violation leave the original in its unique backup.
    function restore(file){
      const backup=displaced.get(file);
      if(!backup)return;
      try{
        L.plain(dir,true);
        if(!E.sameChunk(backup.st,L.plainExact(backup.file)))return;
        fs.linkSync(backup.file,file);
        fs.unlinkSync(backup.file);
        displaced.delete(file);
      }catch{/* Never overwrite a newer result. */}
    }
    function badResult(row,st){
      if(!row.bad || !E.sameChunk(row.bad.st,st))row.bad={st,since:now()};
      return false;
    }
    function settled(row){
      if(!row.bad)return false;
      const shorter=row.bad.st.size<BigInt(row.op.len);
      return now()-row.bad.since >= (shorter?6000:1000);
    }
    function retryDue(row){
      if(row.bad){
        if(now()-row.sent>=45000 && !settled(row))throw problem(3304);
        return settled(row);
      }
      const age=now()-row.sent;
      if(fs.existsSync(row.file))return age>=45000;
      if(row.commandFailed)return now()-row.failedAt>=1000*row.attempts;
      if(row.attempts===1 && arrivals-row.baseline>=18 && age>=5000)return true;
      return age>=(probed?[12000,16000,20000]:[8000,12000,20000])[row.attempts-1];
    }
    async function persist(row,data,st){
      const {file,op}=row;
      const own=!row.existing && row.attempts>0;
      const dest=E.cacheFile(g,j,op);
      const moved=await E.storeChunk(dest,data,own?{file,st,volume}:null);
      if(!await E.verifyStored(g,j,op,stamps)){
        if(L.sha(data)!==op.sha)throw problem(3304);
        await E.storeChunk(dest,data);
        if(!await E.verifyStored(g,j,op,stamps))throw problem(3304);
      }
      if(own && !moved){
        try{
          if(E.sameChunk(L.plainExact(file),st))
            fs.unlinkSync(file);
        }catch{/* A retained Steam copy is harmless. */}
      }
      restore(file);
      verified++;
      if(retrying.delete(file) && !retrying.size)options.onRetry?.(false);
      step(op.compressed,j.d,op.file,row.attempts?op.compressed:0);
    }
    async function collect(row){
      const {file,op}=row;
      if(!fs.existsSync(file)){row.bad=null;return false;}
      L.plain(dir,true);
      let data,st;
      try{
        st=L.plainExact(file);
        if(row.bad && E.sameChunk(row.bad.st,st))return false;
        row.bad=null;
        if(st.size!==BigInt(op.len))return badResult(row,st);
        data=fast && op.len>=65536 ? await fs.promises.readFile(file):fs.readFileSync(file);
      }catch(e){if(['EBUSY','EACCES','EPERM','ENOENT'].includes(e.code))return false;throw e;}
      if(data.length!==op.len || L.sha(data)!==op.sha)return badResult(row,st);
      // Keep the first probe synchronous. Later disk flushes overlap Steam
      // requests. Backpressure is local to this task and errors drain below.
      if(!probed)await persist(row,data,st);
      else {
        const write=persist(row,data,st).catch(e=>{writeFailure??=e;}).finally(()=>writes.delete(write));
        writes.add(write);
      }
      return true;
    }
    // New deliveries take priority over isolated failures. A bounded FIFO
    // prevents unbounded requests if a whole route goes silent.
    // Steam controls the transport. Keep its queue fed without spawning
    // parallel Steam processes or issuing a large backlog on a slow route.
    let batchLimit=9,dispatchCost=0,fast=false;
    let probed=false,window=18,delivered=0,poll=12,arrivals=0,largest=0;
    const retry=[];
    let noDelivery=0,lastClientCheck=-Infinity;
    try{
      while(!exhausted||active.size||retry.length){
        await gate();
        // Steam owns the network queue. Only delivered results consume a
        // JS buffer. Bound their readback/flush queue by observed block size.
        const slots=largest<65536?4:Math.min(4,E.transferCapacity(largest,0));
        while(writes.size>=slots)await Promise.race(writes);
        if(writeFailure)throw writeFailure;
        const rows=[...active.values()];
        let completed=0,stalled=false,slow=false;
        for(let i=0;i<rows.length;){
          if(writes.size>=slots)break;
          const group=rows.slice(i,i+slots-writes.size);
          i+=group.length;
          const results=await Promise.allSettled(group.map(collect));
          for(const [k,result] of results.entries()){
            const row=group[k];
            if(result.status==='rejected')throw result.reason;
            if(result.value){
              if(now()-row.sent>10000)slow=true;
              active.delete(row.file);probed=true;completed++;arrivals++;noDelivery=0;
            }else if(retryDue(row)){
              active.delete(row.file);stalled=true;
              const cause=row.commandFailed?'command':row.bad?'invalid':'silent';
              retrying.add(row.file);
              options.onRetry?.(true);
              options.report?.(cause);
              if(++noDelivery>=maxOutstanding*firstPass)throw problem(3304);
              if(row.attempts>=(tail?extraPass:firstPass)){
                // Only extend the budget for an isolated miss in a working
                // transfer. Never loop indefinitely on a denied first probe.
                if(tail || !(verified || arrivals) || retrying.size>maxOutstanding)throw problem(3304);
                missing.set(row.op.sha,row.op);
              }else retry.push(row);
            }
          }
          await gate();
          if(writeFailure)throw writeFailure;
        }
        delivered+=completed;
        if(stalled && now()-lastClientCheck>=5000){
          const client=L.client();
          if(!client.active||client.game)throw problem(3302);
          lastClientCheck=now();
        }
        if(stalled || slow){
          window=9;batchLimit=9;dispatchCost=0;delivered=0;fast=false;
        }else if(delivered>=window && window<maxOutstanding){
          window+=9;delivered=0;
        }else if(completed && arrivals===1 && window===18 && !tail && !retrying.size &&
            largest>=65536 && largest<=1024**2 && E.transferCapacity(largest,0)>=27 &&
            rows[0].attempts===1 && now()-rows[0].sent<2000){
          // Combine the first two batches on responsive routes, then refill
          // in smaller steps while overlapping up to four disk reads.
          fast=now()-rows[0].sent<500 && dispatchCost<60;
          window=27;
          if(dispatchCost>=90)batchLimit=27;
          else if(fast)batchLimit=18;
        }
        if(completed||stalled){poll=12;show(active.size);}
        // Keep collecting while steam.exe forwards a batch and exits. Never
        // launch two commands at once, and drain the last one even on cancel.
        if(dispatch){
          if(!active.size)await dispatch;
          else if(!completed){
            await Promise.race([dispatch,delay(poll)]);
            poll=Math.min(180,poll+20);
          }
          continue;
        }
        if((retry.length||!exhausted)&&active.size<=(probed?Math.max(4,window-Math.min(batchLimit,Math.ceil(window*.75))):0)){
          const batch=[],capacity=probed?Math.min(batchLimit,window-active.size):1;
          fill: while((retry.length||!exhausted)&&batch.length<capacity){
            let row=(exhausted || retry.length>=(probed?maxOutstanding:2) || noDelivery>=maxOutstanding)?retry.shift():null;
            if(!row){
              const item=pending.next();
              if(item.done){exhausted=true;break;}
              const op=item.value;
              largest=Math.max(largest,op.len);
              if(++checked%32===0){await delay(0);await gate();}
              check(/^[0-9a-f]{40}$/.test(op.sha)&&Number.isSafeInteger(j.d.id),'Invalid chunk');
              const file=path.join(dir,L.APP+'_'+j.d.id+'_'+op.sha+'.chunk');
              if(E.cacheHit(g,j,op,stamps)){
                if(retrying.delete(file) && !retrying.size)options.onRetry?.(false);
                verified++;step(op.compressed,j.d,op.file,0);continue;
              }
              row={op,file,existing:fs.existsSync(file),attempts:0};
            }
            if(fs.existsSync(row.file)){
              const cap=largest<65536?4:Math.min(slots,E.transferCapacity(largest,0));
              while(writes.size>=cap)await Promise.race(writes);
              if(writeFailure)throw writeFailure;
              if(await collect(row)){if(row.attempts)probed=true;noDelivery=0;continue;}
              // A short result can still be an in-progress write. Observe it
              // before taking it out of the way of download_chunk.
              const start=now();
              while(!settled(row) && fs.existsSync(row.file)){
                if(now()-start>=15000)throw problem(3304);
                await sleep(250);await gate();
                if(await collect(row)){if(row.attempts)probed=true;noDelivery=0;continue fill;}
              }
            }
            batch.push(row);
          }
          if(!batch.length)continue;
          if(!started){
            const client=L.client();
            if(!client.active||client.game)throw problem(3302);
            await authenticate(g);started=true;
          }
          await gate();if(writeFailure)throw writeFailure;
          stable(g);
          const disk=fs.statfsSync(path.dirname(dir));
          check(disk.bavail*disk.bsize>512*1024**2,'Steam 缓存盘空间不足。','ARK-2001');
          for(const row of batch){
            if(row.bad && fs.existsSync(row.file)){
              L.plain(dir,true);
              if(!E.sameChunk(row.bad.st,L.plainExact(row.file)))throw problem(3304);
              if(row.existing){
                const file=row.file+'.'+randomUUID()+'.bak';
                fs.renameSync(row.file,file);
                displaced.set(row.file,{file,st:L.plainExact(file)});
                row.existing=false;
              }else{
                fs.unlinkSync(row.file);
              }
            }
            row.bad=null;
            row.commandFailed=false;
            row.sent=now();row.baseline=arrivals;row.attempts++;active.set(row.file,row);
          }
          show(active.size);
          const start=now();
          const args=command(g,j.d,batch.map(row=>row.op));
          const sent=Promise.resolve().then(()=>send(g,args)).then(()=>{
            const cost=now()-start;
            dispatchCost=dispatchCost?0.6*dispatchCost+0.4*cost:cost;
            if(dispatchCost>=90 && !stalled && !slow){fast=false;batchLimit=Math.min(36,batchLimit+9);}
            else if(dispatchCost<60)batchLimit=Math.max(9,batchLimit-9);
          },err=>{
            if(err.code!=='ARK-3304')throw err;
            // A timed-out command may still have handed off some requests.
            // Poll those files before reissuing only the missing ones.
            window=batchLimit=9;dispatchCost=delivered=0;fast=false;
            for(const row of batch)if(active.get(row.file)===row){
              row.commandFailed=true;row.failedAt=now();
            }
          });
          if(!probed)await sent;
          else dispatch=Promise.resolve(sent).catch(e=>{writeFailure??=e;}).finally(()=>{dispatch=null;});
        }else if(active.size && !completed && writes.size<slots){
          await sleep(poll);
          poll=Math.min(180,poll+20);
        }
      }
    }finally{
      await dispatch;
      await Promise.all(writes);
      stamps.index?.flush();
      delete stamps.index;
      for(const file of displaced.keys())restore(file);
    }
    if(writeFailure)throw writeFailure;
    await gate();
    if(missing.size)queue.push({job:{...j,downloads:missing},tail:true});
  }
  return started;
}
module.exports={repairJob,repairSelection,problem,optionalDlc,verifyUnchanged,targets,discover,stable,snapshot,download,shutdown,command,authenticateBinary};
