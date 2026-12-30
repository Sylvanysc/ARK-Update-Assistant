'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const L=require('../src/local'),E=require('../src/engine'),D=require('../src/desktop');
const {create}=require('../src/controller'),{profile}=require('../src/profile');
const native=L.locate,downloader=D.download;
const main='ShooterGame\\Binaries\\Win64\\ArkAscended.exe';
function fixture(t,all=false){
  const parent=fs.realpathSync(os.tmpdir()),steam=fs.mkdtempSync(path.join(parent,'ark-desktop-'));
  t.after(()=>{assert.equal(path.dirname(fs.realpathSync(steam)),parent);fs.rmSync(steam,{recursive:true,force:true});});
  const apps=path.join(steam,'steamapps'),root=path.join(apps,'common','ARK'),file=path.join(apps,'appmanifest_2399830.acf');
  const content=path.join(apps,'content'),store=path.join(steam,'depotcache'),work=path.join(apps,'.ark-update-assistant','2399830','10-11');
  for(const dir of [content,store,path.dirname(path.join(root,main))])fs.mkdirSync(dir,{recursive:true});
  const data=new Map(),old=['AAA','BBB','CCC'],fresh=['XYZ','JKL',all?'RST':'CCC'];
  const ids=[2399831,2849450,9999999],names=[main,'dlc.bin','unknown.bin'];
  let records='';
  for(const [i,id] of ids.entries()){
    records+='"'+id+'" { "manifest" "'+(100+i)+'" "size" "3" "dlcappid" "'+(i?id:2399830)+'" }\n';
    fs.writeFileSync(path.join(root,names[i]),old[i]);
    for(const [n,value] of [[100+i,old[i]],[200+i,fresh[i]]]){
      const sha=L.sha(value);data.set(sha,value);
      const manifest={depot_id:id,gid_manifest:String(n),files:[{filename:names[i],size:3,sha_content:sha,
        chunks:[{offset:0,sha,cb_original:3,cb_compressed:3}]}]};
      fs.writeFileSync(path.join(store,id+'_'+n+'.manifest'),JSON.stringify(manifest));
    }
  }
  const text='"AppState" { "appid" "2399830" "installdir" "ARK" "buildid" "10" "TargetBuildID" "11" "StateFlags" "518" "SizeOnDisk" "9" "BytesDownloaded" "0" "BytesStaged" "0" "InstalledDepots" {\n'+records+'} }';
  fs.writeFileSync(file,text);
  t.mock.method(require('steam-user/components/content_manifest.js'),'parse',b=>JSON.parse(b));
  const runtime={steam:true,game:false,active:true};
  const get=()=>native({steam,report:{}});
  t.mock.method(L,'locate',get);
  t.mock.method(L,'client',()=>({...runtime}));
  t.mock.method(L,'running',()=>({...runtime}));
  t.mock.method(D,'targets',g=>({build:'11',changed:g.depots.slice(0,all?3:2).map((d,i)=>({...d,target:String(200+i)}))}));
  t.mock.method(require('../src/connection'),'signIn',()=>assert.fail('Unexpected independent login'));
  const sent=[];
  const send=async(g,args)=>{
    assert(runtime.steam);
    assert.deepEqual(args.slice(0,4),['-ifrunning','-silent','-url','steam://']);
    for(let k=4;k<args.length;k+=4){
      const [cmd,app,id,hash]=args.slice(k,k+4);
      assert.equal(app,'2399830');assert.equal(cmd,'+download_chunk');
      sent.push(+id);
      if(runtime.drop===+id)continue;
      fs.writeFileSync(path.join(content,app+'_'+id+'_'+hash+'.chunk'),data.get(hash));
    }
  };
  let clock=0;
  t.mock.method(D,'download',(g,jobs,step,gate,show,options)=>downloader(g,jobs,step,gate,show,{
    ...options,send:runtime.send||send,authenticate:async()=>{},now:()=>clock,sleep:async ms=>{clock+=ms;}
  }));
  t.mock.method(D,'shutdown',async()=>{runtime.steam=runtime.active=false;});
  const c=create(profile(steam),'zh-CN'),s=c.state;
  c.action('notice-once');
  async function run(key){
    c.action(key);
    for(let i=0;i<1000;i++){
      if(!s.busy||['start','retry-client'].includes(key)&&s.phase==='review')return;
      await new Promise(r=>setTimeout(r,10));
    }
    assert.fail('stalled '+s.message);
  }
  t.after(async()=>{if(s.phase==='review')await run('cancel');});
  return {runtime,root,content,store,work,file,text,s,get,run,sent,action:c.action};
}
test('desktop default: consent, no auxiliary sign-in, updated and unchanged DLC, shutdown and commit',async t=>{
  const {s,run,sent,root,file,content,text,work}=fixture(t);
  await run('scan');assert.equal(s.mode,'client');assert.equal(s.phase,'ready',s.message);
  assert.equal(s.install.depots.length,3);
  await run('start');assert.equal(s.phase,'review',s.message);
  assert.equal(sent.length,0);assert.equal(s.authorized,false);
  await run('cancel');assert.equal(fs.readFileSync(file,'utf8'),text);assert.equal(sent.length,0);
  await run('start');await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
  assert.deepEqual(sent,[2399831,2849450]);assert.deepEqual(fs.readdirSync(content),[]);
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'XYZ');
  assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'JKL');
  assert.equal(fs.readFileSync(path.join(root,'unknown.bin'),'utf8'),'CCC');
  assert.deepEqual(L.parse(fs.readFileSync(file,'utf8')).depots.map(d=>d.old),['200','201','102']);
  assert(!fs.existsSync(path.join(work,'started.json')));
});
test('desktop failure cannot skip an installed DLC, and fallback is explicit',async t=>{
  const {s,run,store,file,text,sent}=fixture(t);
  fs.unlinkSync(path.join(store,'2849450_201.manifest'));
  await run('scan');assert.equal(s.diagnostic.code,'ARK-3301');
  await run('scan-online');assert.equal(s.mode,'online');assert.equal(s.phase,'online');
  await run('scan-client');assert.equal(s.mode,'client');
  assert.equal(fs.readFileSync(file,'utf8'),text);assert.equal(sent.length,0);
});
test('Steam change after consent preparation stops before dispatch',async t=>{
  const {s,run,file,text,sent}=fixture(t);
  await run('scan');await run('start');
  fs.writeFileSync(file,text.replace('"BytesStaged" "0"','"BytesStaged" "1"'));
  await run('confirm-skip');assert.equal(s.diagnostic.code,'ARK-3303');assert.deepEqual(sent,[]);
});
test('refusing normal shutdown leaves original files intact and verified chunks reusable',async t=>{
  const {s,run,root,file,text,sent,runtime}=fixture(t);
  D.shutdown.mock.mockImplementationOnce(async()=>{throw D.problem(3305);});
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.diagnostic.code,'ARK-3305');assert.equal(fs.readFileSync(file,'utf8'),text);
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'AAA');
  runtime.steam=runtime.active=false;
  await run('scan');await run('start');
  if(s.phase==='review')await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);assert.equal(sent.length,2);
});
test('interrupted write with missing executable: rebuild verified cache without Steam',async t=>{
  const {s,run,root,file,sent,runtime}=fixture(t);
  t.mock.method(E,'writeJob',E.writeJob);
  E.writeJob.mock.mockImplementationOnce(async()=>{throw Error('power loss');});
  await run('scan');await run('start');await run('confirm-skip');assert.equal(s.phase,'error');
  fs.unlinkSync(path.join(root,main));assert(!runtime.steam);
  await run('scan');assert.equal(s.phase,'ready',s.message);assert(s.recovery);
  await run('start');await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'XYZ');
  assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'11');assert.equal(sent.length,2);
});
test('stale recovery cannot restore a missing executable from unrelated data',async t=>{
  const {s,run,root,work}=fixture(t);
  fs.mkdirSync(work,{recursive:true});fs.writeFileSync(path.join(work,'started.json'),'[]');
  fs.unlinkSync(path.join(root,main));await run('scan');assert.equal(s.diagnostic.code,'ARK-3308');
  assert(!fs.existsSync(path.join(root,main)));
});
test('silent attempts are bounded and preserve pre-existing corrupt data',async t=>{
  const {get,content}=fixture(t);const {g,plan}=D.discover(get());let now=0,sends=0;
  const options={authenticate:async()=>{},sleep:async ms=>{now+=ms;},now:()=>now,send:async()=>{sends++;}};
  const run=()=>downloader(g,plan.jobs,()=>{},async()=>{},()=>{},options);
  await assert.rejects(run,{code:'ARK-3304'});assert.equal(sends,3);assert(now>=30000 && now<42000,String(now));
  const old=path.join(content,'2399830_2399831_'+L.sha('XYZ')+'.chunk');
  fs.writeFileSync(old,'BAD');await assert.rejects(run,{code:'ARK-3304'});
  assert.equal(fs.readFileSync(old,'utf8'),'BAD');assert.equal(sends,6);
});


test('the client updates an unknown installed DLC with no extra account query',async t=>{
  const {s,run,root,sent}=fixture(t,true);
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);
  assert.deepEqual(sent,[2399831,2849450,9999999]);
  assert.equal(fs.readFileSync(path.join(root,'unknown.bin'),'utf8'),'RST');
});
test('Steam restarts mid-patch: no commit and retry uses durable chunks',async t=>{
  const {s,run,runtime,file,text,work,sent}=fixture(t);
  const write=E.writeJob;
  t.mock.method(E,'writeJob',write);
  E.writeJob.mock.mockImplementationOnce(async(...args)=>{await write(...args);runtime.steam=true;});
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.phase,'error');assert.equal(fs.readFileSync(file,'utf8'),text);
  assert(fs.existsSync(path.join(work,'started.json')));
  runtime.steam=false;
  await run('scan');assert(s.recovery);await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);assert.equal(sent.length,2);
});
test('restart between cyclic moves uses the journal when the source has been overwritten',async t=>{
  const {root,work}=fixture(t);
  const name='cycle.bin',file=path.join(root,name);
  fs.writeFileSync(file,'AABB');
  const manifest=values=>({files:[{filename:name,sha_content:L.sha(values.join('')),size:4,
    chunks:values.map((v,i)=>({offset:i*2,sha:L.sha(v),cb_original:2,cb_compressed:2}))}]});
  const job=()=>E.makeJob({id:2399831,target:'200'},manifest(['AA','BB']),manifest(['BB','AA']));
  const g={root,work,durable:true};
  const fetch=async()=>assert.fail('Expected local recovery');
  const writer={check(){},async sync(){},async write(_,offset,bytes){
    const fd=fs.openSync(file,'r+');
    try{fs.writeSync(fd,bytes,0,bytes.length,offset);}finally{fs.closeSync(fd);}
  }};
  await assert.rejects(E.writeJob(g,job(),fetch,()=>{throw Error('power loss');},false,writer),/power loss/);
  assert.match(fs.readFileSync(file,'utf8'),/^(AAAA|BBBB)$/);
  const blocks=()=>fs.readdirSync(path.join(work,'2399831','recovery')).filter(v=>v.endsWith('.block'));
  assert.equal(blocks().length,1);
  await E.writeJob(g,job(),fetch,()=>{},true,writer);
  assert.equal(fs.readFileSync(file,'utf8'),'BBAA');
  assert.equal(blocks().length,0);
});
test('Steam v42 sharded index rejects bad header, key table and record digest',t=>{
  const {get}=fixture(t),{steam}=get();
  const {openProducts}=require('../src/steam-catalog'),{crc32}=require('node:zlib');
  const dir=path.join(steam,'appcache','appinfo'),shard=path.join(dir,'appinfo_00.vdf');
  fs.mkdirSync(dir,{recursive:true});
  const keys=Buffer.from('appinfo\0appid\0'),table=Buffer.alloc(80),head=Buffer.alloc(44);
  const data=Buffer.from([0,0,0,0,0,2,1,0,0,0,0,0,0,0,8,8]);
  data.writeUInt32LE(L.APP,10);
  const record=Buffer.concat([Buffer.from(L.sha(data),'hex'),data]);
  table.writeUInt32LE(L.APP,0);table.writeUInt32LE(record.length,8);
  [0x0756442a,1,0,256,1,80,2,keys.length,record.length,crc32(keys,crc32(table))].forEach((v,i)=>head.writeUInt32LE(v,i*4));
  head.writeUInt32LE(crc32(head.subarray(0,40)),40);
  const bytes=Buffer.concat([head,table,keys,record]);
  for(const pos of [-1,40,124,bytes.length-2]){
    const b=Buffer.from(bytes);if(pos!==-1)b[pos]^=1;
    fs.writeFileSync(shard,b);
    const db=openProducts(steam);
    try{assert.equal(db.get(L.APP)?.appid,pos===-1?L.APP:undefined);}finally{db.close();}
  }
});

test('client probes one chunk, pipelines batches, cancels safely and resumes only missing blocks',async t=>{
  const {get,content}=fixture(t),g=get(),data=new Map(),d=g.depots[0];
  const downloads=new Map();
  for(let i=0;i<37;i++){
    const value=Buffer.alloc(256,i),sha=L.sha(value);
    data.set(sha,value);downloads.set(sha,{sha,file:'payload',compressed:128,len:256});
  }
  const sent=[],windows=[],job={downloads,d};
  let cancelled=false,done=0,network=0;
  const run=()=>downloader(g,[job],(n,_,file,bytes)=>{
    done+=n;network+=bytes;
    if(done===128&&sent.length===1&&bytes>0)cancelled=true;
  },async()=>{if(cancelled)throw Error('cancel');},n=>windows.push(n),{
    authenticate:async()=>{},sleep:async()=>{},send:async(_,args)=>{
      const hashes=args.slice(4).filter((_,k)=>k%4===3);
      sent.push(hashes);
      for(const hash of hashes)fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+hash+'.chunk'),data.get(hash));
    }
  });
  await assert.rejects(run,/cancel/);assert.equal(sent.length,1);assert.equal(sent[0].length,1);
  done=0;cancelled=false;
  await run();
  assert.deepEqual(sent.map(batch=>batch.length),[1,1,9,9,9,8]);
  assert.equal(new Set(sent.flat()).size,37);assert.equal(network,37*128);assert.equal(done,37*128);
  assert(Math.max(...windows)<=36);assert.deepEqual(fs.readdirSync(content),[]);
});

test('delayed Steam delivery refills a bounded queue and persists chunks in parallel',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map(),files=new Map();
  for(let i=0;i<92;i++){
    const value=Buffer.alloc(256,i),sha=L.sha(value);
    files.set(sha,value);downloads.set(sha,{sha,file:'large',compressed:128,len:256});
  }
  const E=require('../src/engine'),store=E.storeChunk;
  let outstanding=0,peak=0,now=0,received=0;
  t.mock.method(E,'storeChunk',async(...args)=>{
    peak=Math.max(peak,++outstanding);try{await store(...args);}finally{outstanding--;}
  });
  const queued=[],sent=new Set(),windows=[];
  await downloader(g,[{downloads,d}],()=>received++,async()=>{},n=>windows.push(n),{
    now:()=>now, authenticate:async()=>{},send:async(_,args)=>{
      const batch=args.slice(4).filter((_,k)=>k%4===3);
      assert(batch.length<=9);
      for(const hash of batch){assert(!sent.has(hash));sent.add(hash);queued.push(hash);}
    },sleep:async ms=>{
      now+=ms;assert(now<10000);
      for(const hash of queued.splice(0,9))
        fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+hash+'.chunk'),files.get(hash));
    }
  });
  assert.equal(received,92);assert.equal(peak,4);assert.equal(outstanding,0);
  assert(Math.max(...windows)>16 && Math.max(...windows)<=36);
  assert.equal(windows.at(-1),0);assert.deepEqual(fs.readdirSync(content),[]);
});

test('1002 tells a missing executable apart from an absent library',async t=>{
  const {root,file,text,run,s}=fixture(t);
  fs.unlinkSync(path.join(root,main));
  const report={};
  assert(!native({steam:path.dirname(path.dirname(file)),report}));
  assert.equal(report.missingExe,true);
  t.mock.method(L,'locate',({report})=>native({steam:path.dirname(path.dirname(file)),report}));
  await run('scan');
  assert.equal(s.diagnostic?.code,'ARK-1002');assert.match(s.message,/ArkAscended\.exe/);
  assert.equal(fs.readFileSync(file,'utf8'),text);
});

test('slow client probe keeps a smaller queue, without duplicate retries',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map(),files=new Map();
  for(let i=0;i<23;i++){
    const data=Buffer.alloc(256,i),sha=L.sha(data);
    files.set(sha,data);downloads.set(sha,{sha,file:'large',compressed:128,len:256});
  }
  const windows=[],queued=[],sent=[];
  let now=0;
  await downloader(g,[{downloads,d}],()=>{},async()=>{},n=>windows.push(n),{
    now:()=>now,authenticate:async()=>{},send:async(_,args)=>{
      const batch=args.slice(4).filter((_,k)=>k%4===3);
      queued.push(...batch);sent.push(...batch);
    },sleep:async()=>{
      now+=11000;
      const hashes=queued.splice(0,5);
      for(const hash of hashes)fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+hash+'.chunk'),files.get(hash));
    }
  });
  assert.equal(sent.length,23);assert.equal(Math.max(...windows),9);
});

function missingState(t,flags,bytes='0'){
  const f=fixture(t);
  fs.writeFileSync(f.file,f.text.replace('"StateFlags" "518"','"StateFlags" "'+flags+'"')
    .replace('"BytesStaged" "0"','"BytesStaged" "'+bytes+'"'));
  return f;
}
for(const flag of [54,566])test('reconcile '+flag+' with no staged data, install missing changed file without an extra user action',async t=>{
  const {root,file,s,run,sent}=missingState(t,flag);
  fs.unlinkSync(path.join(root,'dlc.bin'));
  await run('scan');
  assert.equal(s.phase,'ready',s.message);assert.equal(s.reconcile.missing,1);
  await run('start');assert.equal(s.phase,'review',s.message);
  assert(!fs.existsSync(path.join(root,'dlc.bin')));assert.equal(sent.length,0);
  await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
  assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'JKL');
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'XYZ');
  assert.equal(L.parse(fs.readFileSync(file,'utf8')).flags,4);
});
for(const flag of [54,566])test('mixed damage '+flag+' restores a missing DLC and repairs another DLC before commit',async t=>{
  const {root,file,s,run,sent}=missingState(t,flag);
  fs.unlinkSync(path.join(root,'dlc.bin'));
  fs.writeFileSync(path.join(root,'unknown.bin'),'BAD');
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);
  assert.equal(fs.readFileSync(path.join(root,'unknown.bin'),'utf8'),'CCC');
  assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'JKL');
  assert.equal(sent.filter(id=>id===9999999).length,1);
  assert.equal(L.parse(fs.readFileSync(file,'utf8')).flags,4);
});
test('reconcile stops on nonzero staging or an active staging directory',async t=>{
  const {file,run,s,sent}=missingState(t,566,'1');
  await run('scan');assert.equal(s.diagnostic.code,'ARK-1109');
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('"BytesStaged" "1"','"BytesStaged" "0"'));
  const stage=path.join(path.dirname(file),'downloading','2399830');
  fs.mkdirSync(stage,{recursive:true});fs.writeFileSync(path.join(stage,'pending'),'data');
  await run('scan');assert.equal(s.diagnostic.code,'ARK-3303');assert.equal(sent.length,0);
});
test('reconcile verifies unchanged DLC too and stops before writing on any mismatch',async t=>{
  const {root,file,s,run}=missingState(t,54);
  const before=fs.readFileSync(file,'utf8');
  fs.writeFileSync(path.join(root,'unknown.bin'),'BAD');
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.diagnostic?.code,'ARK-4001');assert.equal(s.failedFile,'unknown.bin');
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'AAA');
  assert.equal(fs.readFileSync(file,'utf8'),before);
});
for(const mixed of [false,true])test('interrupted restoration replays the same plan, mixed damage='+mixed,async t=>{
  const {root,file,s,run}=missingState(t,566);
  if(mixed)fs.writeFileSync(path.join(root,'unknown.bin'),'BAD');
  fs.unlinkSync(path.join(root,'dlc.bin'));
  t.mock.method(E,'commit',E.commit);
  E.commit.mock.mockImplementationOnce(()=>{throw Error('injected interruption');});
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.phase,'error');assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'JKL');
  await run('scan');assert.equal(s.phase,'ready',s.message);assert(s.recovery);
  await run('start');await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
  assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'11');
  assert.equal(fs.readFileSync(path.join(root,'unknown.bin'),'utf8'),'CCC');
});
test('exact complete files do not trigger 4001 or duplicate writes',async t=>{
  const {root,s,run}=fixture(t);
  fs.writeFileSync(path.join(root,main),'XYZ');
  const before=fs.statSync(path.join(root,main)).mtimeMs;
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);
  assert.equal(fs.statSync(path.join(root,main)).mtimeMs,before);
});
test('backup and confirm continues only after a verified snapshot; cancellation or failure keeps review open',async t=>{
  const {s,run,sent,root,action}=fixture(t), B=require('../src/backup');
  const dir=path.join(path.dirname(path.dirname(root)),'backups');fs.mkdirSync(dir);
  const choose=t.mock.method(B,'choose',async()=>dir);
  choose.mock.mockImplementationOnce(async()=>null);
  const snap=t.mock.method(B,'snapshot',async()=>({bytes:5,name:'verified'}));
  snap.mock.mockImplementationOnce(async()=>{throw Error('disk full');});
  await run('scan');await run('start');
  for(const state of ['idle','failed']){
    // Snapshot & picker mocks return immediately, allowing the UI to poll.
    action('confirm-backup');await new Promise(r=>setImmediate(r));
    assert.equal(s.phase,'review');assert.equal(s.backup.status,state);assert.equal(sent.length,0);
  }
  await run('confirm-backup');assert.equal(s.phase,'finished',s.message);
  assert.equal(snap.mock.callCount(),2);
});

test('first dispatch precedes scanning the cache tail and next commands overlap slow flushes',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map(),files=new Map();
  for(let i=0;i<36;i++){
    const data=Buffer.alloc(256,i),sha=L.sha(data);
    files.set(sha,data);downloads.set(sha,{sha,file:'large',compressed:128,len:256});
  }
  const store=E.storeChunk, cached=E.cached;
  let writes=0,overlap=false,checked=0,sends=0;
  t.mock.method(E,'cached',(...args)=>{checked++;return cached(...args);});
  t.mock.method(E,'storeChunk',async(...args)=>{
    writes++;
    try{await new Promise(r=>setTimeout(r,8));await store(...args);}finally{writes--;}
  });
  await downloader(g,[{downloads,d}],()=>{},async()=>{},()=>{},{
    authenticate:async()=>{},send:async(_,args)=>{
      if(!sends++)assert.equal(checked,1);
      if(writes)overlap=true;
      for(const hash of args.slice(4).filter((_,k)=>k%4===3))
        fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+hash+'.chunk'),files.get(hash));
    }
  });
  assert(overlap);assert.equal(writes,0);assert.equal(sends,5);
});
test('a failed probe flush never enters the write stage',async t=>{
  const {s,run,root,file,text}=fixture(t);
  t.mock.method(E,'storeChunk',async()=>{throw Object.assign(Error('ENOSPC'),{code:'ENOSPC'});});
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.diagnostic.code,'ENOSPC');
  assert.equal(fs.readFileSync(file,'utf8'),text);
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'AAA');
});

test('background flush error drains other writes before returning and leaves the install untouched',async t=>{
  const {get,content,file,text}=fixture(t),g=get(),d=g.depots[0],downloads=new Map(),files=new Map();
  for(let i=0;i<22;i++){
    const data=Buffer.alloc(256,i),sha=L.sha(data);
    files.set(sha,data);downloads.set(sha,{sha,file:'large',compressed:128,len:256});
  }
  const store=E.storeChunk;
  let writes=0,peak=0,i=0;
  t.mock.method(E,'storeChunk',async(...args)=>{
    peak=Math.max(peak,++writes);const n=i++;
    try{
      if(n===1)throw Object.assign(Error('disk full'),{code:'ENOSPC'});
      await new Promise(r=>setTimeout(r,12));await store(...args);
    }finally{writes--;}
  });
  await assert.rejects(downloader(g,[{downloads,d}],()=>{},async()=>{},()=>{},{
    authenticate:async()=>{},send:async(_,args)=>{
      for(const hash of args.slice(4).filter((_,k)=>k%4===3))
        fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+hash+'.chunk'),files.get(hash));
    }
  }),{code:'ENOSPC'});
  assert(peak>1);assert.equal(writes,0);assert.equal(fs.readFileSync(file,'utf8'),text);
});
test('client restores a missing executable only with matching locked state and manifests',async t=>{
  const {root,file,s,run}=missingState(t,566);
  fs.unlinkSync(path.join(root,main));
  t.mock.method(L,'locate',opts=>native({...opts,steam:path.dirname(path.dirname(file))}));
  await run('scan');assert.equal(s.phase,'ready',s.message);assert.equal(s.reconcile.missing,1);
  await run('start');await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'XYZ');
});

function pendingMap(t){
  const fixtureData=fixture(t);
  const {text,file}=fixtureData;
  const acf=text.replace('"TargetBuildID" "11"','"TargetBuildID" "10"')
    .replace('"StateFlags" "518"','"StateFlags" "1044"')
    .replace('"BytesDownloaded" "0" "BytesStaged" "0"',
      '"BytesToDownload" "22081359360" "BytesDownloaded" "227373072" "BytesToStage" "25445261639" "BytesStaged" "88098271"')
    .replace(/}$/, '"StagedDepots" { "4558490" { "manifest" "6511404043532284545" "size" "25445261639" "dlcappid" "4558490" } } '+
      '"DlcDownloads" { "4558490" { "BytesToDownload" "22081359360" "BytesDownloaded" "227373072" } } }');
  fs.writeFileSync(file,acf);
  D.targets.mock.mockImplementation(()=>({build:'10',changed:[]}));
  return {...fixtureData,acf};
}
test('optional Steam map in progress: report separately, never allow patch or change Steam progress',async t=>{
  const {run,file,acf,s,action,sent}=pendingMap(t);
  for(const flags of [1044,1052,1556]){
    const input=acf.replace('"1044"','"'+flags+'"');
    fs.writeFileSync(file,input);
    await run('scan');
    assert.equal(s.phase,'current',s.message);
    assert.equal(s.install.optionalDlc.id,4558490);
    assert.equal(s.install.optionalDlc.remaining,22081359360-227373072);
    assert.equal(s.install.depots.length,3);
    assert.throws(()=>action('start'));
    assert.deepEqual(sent,[]);
    assert.equal(fs.readFileSync(file,'utf8'),input);
  }
});
test('ambiguous transfers, changed installed content and interrupted writes keep their safety checks',async t=>{
  const {run,file,acf,s,get}=pendingMap(t);
  for(const input of [acf.replace('"10"','"9"'),acf.replace('DlcDownloads','Unknown'),
      acf.replace('22081359360','22081359361'),acf.replaceAll('4558490','2849450'),
      acf.replace('25445261639','25445261640'),acf.replace('"1044"','"1046"')]){
    fs.writeFileSync(file,input);await run('scan');
    assert.equal(s.diagnostic?.code,'ARK-1109',s.message);
    assert(!s.install.optionalDlc);
  }
  fs.writeFileSync(file,acf);
  assert(!D.optionalDlc({...get(),interrupted:true},s.catalog));
  D.targets.mock.mockImplementationOnce(()=>({build:'10',changed:[{id:2399831}]}));
  await run('scan');assert.equal(s.diagnostic.code,'ARK-1109');
});
test('installed Dragontopia updates through the Steam client transport and commits its new manifest',async t=>{
  const {root,store,run,file,s,sent}=fixture(t,true);
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replaceAll('9999999','4558490'));
  for(const gid of [102,202]){
    const m=JSON.parse(fs.readFileSync(path.join(store,'9999999_'+gid+'.manifest')));
    m.depot_id=4558490;
    fs.writeFileSync(path.join(store,'4558490_'+gid+'.manifest'),JSON.stringify(m));
  }
  await run('scan');assert.equal(s.phase,'ready',s.message);
  await run('start');await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
  assert(sent.includes(4558490));
  assert.equal(fs.readFileSync(path.join(root,'unknown.bin'),'utf8'),'RST');
  assert.equal(L.parse(fs.readFileSync(file,'utf8')).depots.find(d=>d.id===4558490).old,'202');
});

test('566 accepts a zero-byte Steam placeholder but rejects a non-empty local file',async t=>{
  const {root,s,run,store}=missingState(t,566);
  const filename='StagedBuild_ShooterGame.ini';
  for(const gid of [100,200]){
    const p=path.join(store,'2399831_'+gid+'.manifest'),m=JSON.parse(fs.readFileSync(p));
    m.files.push({filename,size:0,sha_content:'0'.repeat(40),chunks:[]});
    fs.writeFileSync(p,JSON.stringify(m));
  }
  fs.writeFileSync(path.join(root,filename),'x');
  await run('scan');assert.equal(s.diagnostic.code,'ARK-4001');
  fs.writeFileSync(path.join(root,filename),'');
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);
});
test('534 only allows a paused, untouched Steam client transfer with stable staging',async t=>{
  const {s,run,file}=missingState(t,534);
  await run('scan');assert.equal(s.phase,'ready',s.message);
  const initial=fs.readFileSync(file,'utf8');
  fs.writeFileSync(file,initial.replace('"BytesStaged" "0"','"BytesStaged" "1"'));
  await run('scan');assert.equal(s.diagnostic.code,'ARK-1109');
  fs.writeFileSync(file,initial);
  const stage=path.join(path.dirname(file),'downloading','2399830');
  fs.mkdirSync(stage,{recursive:true});fs.writeFileSync(path.join(stage,'pending'),'data');
  await run('scan');assert.equal(s.diagnostic.code,'ARK-3303');
});

test('new Steam files move to same-volume cache, existing Steam files stay untouched',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0];
  const data=Buffer.from('new'),sha=L.sha(data),op={sha,file:'x',len:3,compressed:2};
  const job={d,downloads:new Map([[sha,op]])};
  const src=path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk'),dest=E.cacheFile(g,job,op);
  let ino;
  const run=()=>downloader(g,[job],()=>{},async()=>{},()=>{},{authenticate:async()=>{},send:async()=>{
    fs.writeFileSync(src,data);ino=fs.statSync(src,{bigint:true}).ino;
  }});
  await run();
  assert(!fs.existsSync(src));assert.equal(fs.statSync(dest,{bigint:true}).ino,ino);assert.deepEqual(E.cached(g,job,op),data);
  fs.unlinkSync(dest);fs.writeFileSync(src,data);
  await run();assert.deepEqual(fs.readFileSync(src),data);
  assert.notEqual(fs.statSync(src,{bigint:true}).ino,fs.statSync(dest,{bigint:true}).ino);
});
test('warm cache is read once and late changes are still detected before patching',async t=>{
  const {get}=fixture(t),g=get(),d=g.depots[0];
  const data=Buffer.from('new'),sha=L.sha(data),op={sha,file:'x',len:3,compressed:2};
  const job={d,downloads:new Map([[sha,op]])},dest=E.cacheFile(g,job,op);
  L.folder(path.dirname(dest));fs.writeFileSync(dest,data);
  const read=fs.readFileSync;let reads=0;
  t.mock.method(fs,'readFileSync',(file,...args)=>{if(file===dest)reads++;return read(file,...args);});
  const run=step=>downloader(g,[job],step,async()=>{},()=>{},{send:()=>assert.fail()});
  await run(()=>{});assert.equal(reads,1);
  await assert.rejects(run(()=>{fs.unlinkSync(dest);fs.writeFileSync(dest,'bad');}),{code:'ARK-3304'});
});
test('Steam retries a single lost delivery early without repeating successful blocks',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map(),files=new Map();
  for(let i=0;i<32;i++){
    const data=Buffer.alloc(256,i),sha=L.sha(data);
    files.set(sha,data);downloads.set(sha,{sha,file:'large',compressed:128,len:256});
  }
  let now=0,lost,repeat=0;
  const sent=new Set();
  await downloader(g,[{d,downloads}],()=>{},async()=>{},()=>{},{
    now:()=>now,authenticate:async()=>{},sleep:async ms=>{now+=ms;},
    send:async(_,args)=>{
      for(let k=7;k<args.length;k+=4){
        const hash=args[k];
        if(sent.has(hash)){assert.equal(hash,lost);repeat++;}
        sent.add(hash);
        if(!lost&&sent.size===2){lost=hash;continue;}
        fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+hash+'.chunk'),files.get(hash));
      }
    }
  });
  assert.equal(repeat,1);assert.equal(sent.size,32);assert(now<15000,'single missing block waited '+now);
});

test('Steam can collect chunks during client command completion without overlapping two commands',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map(),files=new Map();
  for(let i=0;i<21;i++){
    const data=Buffer.alloc(256,i),sha=L.sha(data);
    files.set(sha,data);downloads.set(sha,{sha,file:'large',compressed:128,len:256});
  }
  let sending=false,overlap=false,done=0,commands=0;
  const store=E.storeChunk;
  t.mock.method(E,'storeChunk',async(...args)=>{
    if(sending && commands===2)overlap=true;
    return store(...args);
  });
  await downloader(g,[{downloads,d}],n=>done+=n,async()=>{},()=>{},{
    authenticate:async()=>{},send:async(_,args)=>{
      assert(!sending);sending=true;commands++;
      await new Promise(r=>setTimeout(r,4));
      for(let k=7;k<args.length;k+=4){
        const sha=args[k];
        fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk'),files.get(sha));
      }
      await new Promise(r=>setTimeout(r,45));sending=false;
    }
  });
  assert(overlap);assert(!sending);assert.equal(done,128*21);
});
test('a failed Steam dispatch drains pending cache work and never reports success',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map();
  for(const data of [Buffer.from('a'),Buffer.from('b')]){
    const sha=L.sha(data);downloads.set(sha,{sha,file:'large',compressed:1,len:1});
  }
  let n=0;
  await assert.rejects(downloader(g,[{downloads,d}],()=>{},async()=>{},()=>{},{
    authenticate:async()=>{},send:async(_,args)=>{
      fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+args[7]+'.chunk'),n++?'b':'a');
      if(n===2){await new Promise(r=>setTimeout(r,20));throw Error('late failure');}
    }
  }),/late failure/);
  assert.equal(n,2);
});

test('client stops on corrupt fresh data before reporting any verified progress',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],data=Buffer.alloc(2**20,42),sha=L.sha(data);
  const op={sha,len:data.length,compressed:123,file:'test'},job={d,downloads:new Map([[sha,op]])};
  const store=E.storeChunk;
  t.mock.method(E,'storeChunk',async(...args)=>{
    const moved=await store(...args);
    fs.writeFileSync(args[0],Buffer.alloc(data.length));
    return moved;
  });
  let done=0;
  await assert.rejects(downloader(g,[job],n=>done+=n,async()=>{},()=>{},{
    authenticate:async()=>{},send:async()=>fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk'),data),
  }),{code:'ARK-3304'});
  assert.equal(done,0);
});

test('bad Steam results are replaced on demand and a valid cache survives a later retry',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0];
  for(const initial of ['BAD','X',null]){
    const data=Buffer.from(initial==='BAD'?'XYZ':initial==='X'?'ABC':'123'),sha=L.sha(data);
    const op={sha,len:3,compressed:2},j={d,downloads:new Map([[sha,op]])};
    const file=path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk');
    if(initial)fs.writeFileSync(file,initial);
    let now=0,sent=0,total=0;
    const options={now:()=>now,sleep:async ms=>{now+=ms;},authenticate:async()=>{},send:async()=>{
      assert(!fs.existsSync(file));
      sent++;fs.writeFileSync(file,!initial && sent===1?'BAD':data);
    }};
    await downloader(g,[j],n=>total+=n,async()=>{},()=>{},options);
    assert.deepEqual(E.cached(g,j,op),data);assert.equal(total,2);
    assert.equal(sent,initial?1:2);assert(now<10000);
    await downloader(g,[j],()=>{},async()=>{},()=>{},{...options,send:assert.fail});
  }
});
test('a partial Steam file that finishes during the grace period is not replaced',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],sha=L.sha('XYZ');
  const op={sha,len:3,compressed:2},j={d,downloads:new Map([[sha,op]])};
  const file=path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk');
  fs.writeFileSync(file,'X');let now=0;
  await downloader(g,[j],()=>{},async()=>{},()=>{},{now:()=>now,send:assert.fail,
    sleep:async ms=>{now+=ms;if(now>=200)fs.writeFileSync(file,'XYZ');}});
  assert.equal(fs.readFileSync(file,'utf8'),'XYZ');
});

test('a persistent bad client payload stops after three commands without progress',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],sha=L.sha('XYZ');
  const op={sha,len:3,compressed:2},j={d,downloads:new Map([[sha,op]])};
  const file=path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk');
  let now=0,calls=0;
  await assert.rejects(downloader(g,[j],assert.fail,async()=>{},()=>{},{
    now:()=>now,sleep:async ms=>{now+=ms;},authenticate:async()=>{},send:async()=>{
      calls++;fs.writeFileSync(file,'BAD');
    }
  }),{code:'ARK-3304'});
  assert.equal(calls,3);assert.equal(E.cached(g,j,op),null);
});
test('a single Steam cache readback fault is repaired from memory without a second request',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],sha=L.sha('XYZ');
  const op={sha,len:3,compressed:2},j={d,downloads:new Map([[sha,op]])};
  const file=path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk');
  let calls=0,writes=0,total=0;
  const store=E.storeChunk;
  t.mock.method(E,'storeChunk',async(...args)=>{
    const moved=await store(...args);
    if(!writes++)fs.writeFileSync(args[0],'BAD');
    return moved;
  });
  await downloader(g,[j],n=>total+=n,async()=>{},()=>{},{
    authenticate:async()=>{},send:async()=>{calls++;fs.writeFileSync(file,'XYZ');}
  });
  assert.deepEqual([calls,writes,total],[1,2,2]);
  assert.equal(E.cached(g,j,op).toString(),'XYZ');
});

test('idle 1044 salvages truncated file then resumes after interrupted commit',async t=>{
  const {s,run,root,file}=missingState(t,1044);
  fs.writeFileSync(path.join(root,'dlc.bin'),'J');
  await run('scan');assert.equal(s.phase,'ready',s.message);
  await run('start');assert.equal(s.phase,'review',s.message);assert.equal(s.repair.files,1);
  t.mock.method(E,'commit',E.commit).mock.mockImplementationOnce(()=>{throw Error('stop before commit')});
  await run('confirm-skip');assert.equal(s.phase,'error');
  await run('scan');assert(s.recovery,s.message);await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'11');
});
test('matching build with different depot ids rechecks content and refuses lower target',async t=>{
  const {s,run,file,text}=fixture(t);
  fs.writeFileSync(file,text.replace('"buildid" "10"','"buildid" "12"'));
  await run('scan');assert.equal(s.diagnostic.code,'ARK-3301');
  fs.writeFileSync(file,text.replace('"buildid" "10"','"buildid" "11"'));
  await run('scan');assert.equal(s.phase,'ready',s.message);
  await run('start');await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
});
test('slow command forwarding grows batches without simultaneous Steam commands',async t=>{
 const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map(),data=new Map(),sizes=[];
 for(let i=0;i<85;i++){const b=Buffer.from([i]),sha=L.sha(b);data.set(sha,b);downloads.set(sha,{sha,file:'game',len:1,compressed:1});}
 let now=0,busy=false;
 await downloader(g,[{downloads,d}],()=>{},async()=>{},()=>{},{
   now:()=>now,authenticate:async()=>{},sleep:async ms=>{now+=ms},send:async(_,args)=>{
     assert(!busy);busy=true;
     const batch=args.slice(4).filter((_,i)=>i%4===3);sizes.push(batch.length);
     for(const sha of batch)fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk'),data.get(sha));
     now+=155;busy=false;
   }});
 assert(Math.max(...sizes)>9 && Math.max(...sizes)<=36);
});

test('restore a missing file from an unchanged depot without changing its installed manifest',async t=>{
 const {s,run,root,file}=missingState(t,566);
 fs.unlinkSync(path.join(root,'unknown.bin'));
 await run('scan');assert.equal(s.phase,'ready',s.message);
 await run('start');await run('confirm-skip');
 assert.equal(s.phase,'finished',s.message);
 assert.equal(fs.readFileSync(path.join(root,'unknown.bin'),'utf8'),'CCC');
 assert.equal(L.parse(fs.readFileSync(file,'utf8')).depots[2].old,'102');
});
test('already current build with missing content can restore the missing file alone',async t=>{
 const {s,run,root,file,text,sent}=fixture(t);
 fs.writeFileSync(file,text.replace('"518"','"566"').replace('"11"','"10"'));
 D.targets.mock.mockImplementation(()=>({build:'10',changed:[]}));
 fs.unlinkSync(path.join(root,'dlc.bin'));
 await run('scan');assert.equal(s.phase,'ready',s.message);
 await run('start');await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
 assert.deepEqual(sent,[2849450]);assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'BBB');
});
test('replacement after inspection cannot reuse preflight evidence',async t=>{
 const {s,run,root,file,text}=fixture(t);
 await run('scan');await run('start');assert.equal(s.phase,'review');
 const p=path.join(root,main);fs.unlinkSync(p);fs.writeFileSync(p,'ZZZ');
 await run('confirm-skip');assert.equal(s.diagnostic.code,'ARK-4001');
 assert.equal(fs.readFileSync(file,'utf8'),text);assert.equal(fs.readFileSync(p,'utf8'),'ZZZ');
});

for(const damage of ['A','BAD'])test('unchanged file in a changed depot is repaired alongside a missing file: '+damage,async t=>{
 const {s,run,root,store}=missingState(t,566);
 for(const gid of [100,200]){
   const p=path.join(store,'2399831_'+gid+'.manifest'),m=JSON.parse(fs.readFileSync(p));
   m.files.push({...m.files[0],filename:'extra.ucas',sha_content:L.sha('AAA'),chunks:[{offset:0,cb_original:3,cb_compressed:3,sha:L.sha('AAA')}]});
   fs.writeFileSync(p,JSON.stringify(m));
 }
 const get=L.locate;
 const {steam}=get();

 const acf=path.join(steam,'steamapps','appmanifest_2399830.acf');
 fs.writeFileSync(acf,fs.readFileSync(acf,'utf8').replace('"size" "3"','"size" "6"').replace('"SizeOnDisk" "9"','"SizeOnDisk" "12"'));
 fs.writeFileSync(path.join(root,'extra.ucas'),damage);
 fs.unlinkSync(path.join(root,'dlc.bin'));
 await run('scan');await run('start');assert.equal(s.phase,'review',s.message);
 await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
 assert.equal(fs.readFileSync(path.join(root,'extra.ucas'),'utf8'),'AAA');
});

test('same build, corrupt flag and damaged same-size DLC are repairable',async t=>{
 const {s,run,root,file,text,sent}=fixture(t);
 fs.writeFileSync(file,text.replace('"518"','"132"').replace('"11"','"10"'));
 D.targets.mock.mockImplementation(()=>({build:'10',changed:[]}));
 fs.writeFileSync(path.join(root,'dlc.bin'),'BAD');
 await run('scan');assert.equal(s.phase,'ready',s.message);
 await run('start');assert.equal(s.phase,'review',s.message);
 assert.equal(s.totals.download,3);assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'BAD');
 await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
 assert.deepEqual(sent,[2849450]);assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'BBB');
});

test('091 client stays active: delay a missing chunk, finish later depots, then fill the hole',async t=>{
  const {runtime,s,run,sent,root}=fixture(t,true);
  runtime.drop=2849450;
  const original=D.download;
  t.mock.method(D,'download',(...args)=>{
    const options=args[5],report=options.report;
    options.report=reason=>{report(reason);if(reason==='tail')runtime.drop=null;};
    return original(...args);
  });
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);
  assert.deepEqual(sent,[2399831,2849450,2849450,2849450,9999999,2849450]);
  assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'JKL');
});
test('091 real controller: persistent timeout, rescan and resume reuses checks and cached data',async t=>{
  const {runtime,s,run,sent,root,work,file,text}=fixture(t);
  runtime.drop=2849450;
  const digest=E.digest,read=fs.readFileSync;
  let checks=0,reads=0;
  t.mock.method(E,'digest',(...args)=>{checks++;return digest(...args)});
  t.mock.method(fs,'readFileSync',(p,...args)=>{
    if(String(p).startsWith(work)&&String(p).endsWith('.chunk'))reads++;
    return read(p,...args);
  });
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.diagnostic.code,'ARK-3304');assert(runtime.active);
  assert.equal(checks,2);assert.equal(sent.length,6);
  assert.equal(read(file,'utf8'),text);assert(!fs.existsSync(path.join(work,'started.json')));
  assert.equal(read(path.join(root,main),'utf8'),'AAA');
  runtime.drop=null;sent.length=0;reads=0;
  await run('retry-client');assert.equal(s.phase,'review',s.message);
  assert.equal(s.repair.skipped,6);assert.equal(checks,2);
  await run('confirm-skip');assert.equal(s.phase,'finished',s.message);
  assert.deepEqual(sent,[2849450]);assert.equal(checks,2);
  assert.equal(read(path.join(root,main),'utf8'),'XYZ');
  // Previous chunk read at write time only; new one is also checked on arrival.
  assert.equal(reads,3);
});
test('091 command error accepts a late delivery without repeating it',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0];
  const sha=L.sha('abc'),downloads=new Map([[sha,{len:3,compressed:3,sha}]]);
  let now=0,calls=0;
  await downloader(g,[{d,downloads}],()=>{},async()=>{},()=>{},{
    authenticate:async()=>{}, now:()=>now, sleep:async ms=>{now+=ms;},
    send:async()=>{
      if(++calls===2)fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk'),'abc');
      throw D.problem(3304);
    }
  });
  assert.equal(calls,2);
});
test('091 corrupted first probe yields to pending requests; cancellation during the tail never writes',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map();
  const keys=['a','b','c'].map(x=>L.sha(x));
  for(const sha of keys)downloads.set(sha,{sha,len:1,compressed:1});
  let now=0,cancel=false;const sent=[];
  await assert.rejects(downloader(g,[{d,downloads}],()=>{},async()=>{if(cancel)throw Error('cancel');},()=>{},{
    authenticate:async()=>{},now:()=>now,sleep:async ms=>{now+=ms;},
    report:reason=>{if(reason==='tail')cancel=true;},
    send:async(_,args)=>{
      for(let i=7;i<args.length;i+=4){
        const sha=args[i],n=keys.indexOf(sha);sent.push(n);
        fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk'),'xbc'[n]);
      }
    }
  }),/cancel/);
  assert.deepEqual(sent,[0,1,2,0,0]);
});

test('091 one silent block across a long queue recovers after three misses without double counting',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map(),data=new Map();
  for(let i=0;i<160;i++){
    const b=Buffer.alloc(256,i),sha=L.sha(b);
    downloads.set(sha,{sha,len:b.length,compressed:128,file:'big'});
    data.set(sha,b);
  }
  const lost=[...downloads.keys()][5],attempts=new Map(),status=[];
  let clock=0,done=0,net=0;
  await downloader(g,[{d,downloads}],(n,_,f,received)=>{done+=n;net+=received;},async()=>{},()=>{},{
    now:()=>clock,sleep:async ms=>{clock+=ms;},authenticate:async()=>{},onRetry:v=>status.push(v),
    send:async(_,args)=>{
      for(let k=7;k<args.length;k+=4){
        const sha=args[k],n=(attempts.get(sha)||0)+1;
        attempts.set(sha,n);
        if(sha===lost && n<=3)continue;
        fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+sha+'.chunk'),data.get(sha));
      }
    }
  });
  assert.equal(done,160*128);assert.equal(net,done);
  assert.equal(attempts.size,160);assert.equal(attempts.get(lost),4);
  assert.equal([...attempts.values()].filter(x=>x>1).length,1);
  assert.equal(status[0],true);assert.equal(status.at(-1),false);
});


// Fault injection uses a temporary Steam library and virtual time only.
function networkFaults(t,count,size=512){
  const f=fixture(t),g=f.get(),d=g.depots[0],downloads=new Map(),payload=new Map(),attempts=new Map();
  for(let n=0;n<count;n++){
    const data=Buffer.alloc(size);data.writeUInt32LE(n);
    const sha=L.sha(data);payload.set(sha,data);
    downloads.set(sha,{sha,len:data.length,compressed:256,file:'sim.ucas'});
  }
  const keys=[...downloads.keys()],job={d,downloads};
  const file=sha=>path.join(f.content,L.APP+'_'+d.id+'_'+sha+'.chunk');
  const deliver=sha=>fs.writeFileSync(file(sha),payload.get(sha));
  let clock=0,done=0;
  const run=async({send,gate,sleep,report}={})=>{
    await downloader(g,[job],n=>{done+=n;},gate||(()=>{}),()=>{},{
      now:()=>clock,authenticate:async()=>{},report,
      sleep:async ms=>{clock+=ms;await sleep?.(clock);},
      send:async(_,args)=>{
        const batch=args.slice(7).filter((_,k)=>k%4===0);
        for(const sha of batch)attempts.set(sha,(attempts.get(sha)||0)+1);
        if(send)await send(batch);
        else batch.forEach(deliver);
      }
    });
    assert.equal(done,256*count);
    for(const [sha,op] of downloads)assert.deepEqual(E.cached(g,job,op),payload.get(sha));
  };
  return {...f,g,job,keys,attempts,deliver,file,run,advance:ms=>{clock+=ms;}};
}
test('healthy Steam probe followed by a lost large batch retries only the missing ranges',async t=>{
  t.mock.method(os,'freemem',()=>4*1024**3);
  const f=networkFaults(t,84,128*1024),batches=[];
  await f.run({send:batch=>{
    batches.push(batch);
    f.advance(150);
    if(batches.length!==2)batch.forEach(f.deliver);
  }});
  assert.equal(batches[0].length,1);
  assert.equal(batches[1].length,27);
  for(const [sha,count] of f.attempts)assert.equal(count,batches[1].includes(sha)?2:1);
});
test('fault: two-minute pause and partial late delivery do not time out a healthy request',async t=>{
  const f=networkFaults(t,1),key=f.keys[0];
  let paused=false,ready=false;
  await f.run({
    send:()=>{fs.writeFileSync(f.file(key),'partial');ready=true;},
    gate:()=>{if(ready&&!paused){paused=true;f.advance(120000);}},
    sleep:()=>f.deliver(key)
  });
  assert(paused);assert.equal(f.attempts.get(key),1);
});
test('fault: complete batch lost and another command reports failure after partial delivery',async t=>{
  const f=networkFaults(t,85),lost=new Set(),reasons=[];
  let calls=0;
  await f.run({report:r=>reasons.push(r),send:batch=>{
    calls++;
    if(calls===2){batch.forEach(k=>lost.add(k));return;}
    if(calls===3){
      batch.slice(0,3).forEach(f.deliver);
      batch.slice(3).forEach(k=>lost.add(k));
      throw D.problem(3304);
    }
    batch.forEach(f.deliver);
  }});
  assert(lost.size>=9);
  for(const [sha,n] of f.attempts)assert.equal(n,lost.has(sha)?2:1);
  assert(reasons.includes('command'));assert(reasons.includes('silent'));
});
test('fault: Steam closes during transfer, stop retrying before issuing more requests',async t=>{
  const f=networkFaults(t,4);
  await assert.rejects(f.run({send:()=>{f.runtime.steam=f.runtime.active=false;}}),{code:'ARK-3302'});
  assert.equal(f.attempts.size,1);
});
test('fault: queued ARK target changes while a block is outstanding',async t=>{
  const f=networkFaults(t,3);
  await assert.rejects(f.run({send:batch=>{
    batch.forEach(f.deliver);
    fs.writeFileSync(f.g.file,f.text.replace('"TargetBuildID" "11"','"TargetBuildID" "12"'));
  }}),{code:'ARK-3303'});
  assert.equal(f.attempts.size,1);
});
test('fault: game volume loses space after confirmation, no game write or commit',async t=>{
  const {s,run,work,file,text,root,runtime}=fixture(t);
  const stat=fs.statfsSync;
  t.mock.method(fs,'statfsSync',(p,...args)=>p===root && !runtime.active?{bavail:0,bsize:4096}:stat(p,...args));
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.diagnostic?.code,'ARK-2001');
  assert(!fs.existsSync(path.join(work,'started.json')));
  assert.equal(fs.readFileSync(file,'utf8'),text);
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'AAA');
});
test('fault: earlier depot cache corrupted while waiting for DLC is repaired before Steam shutdown',async t=>{
  const {runtime,run,s,work,content,sent,root}=fixture(t);
  const first=path.join(work,'2399831',L.sha('XYZ')+'.chunk');
  runtime.send=async(_,args)=>{
    const id=+args[6];sent.push(id);
    if(id===2849450)fs.writeFileSync(first,'BAD');
    fs.writeFileSync(path.join(content,'2399830_'+id+'_'+args[7]+'.chunk'),id===2399831?'XYZ':'JKL');
  };
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);
  assert.deepEqual(sent,[2399831,2849450,2399831]);
  assert.equal(s.done.download,s.totals.download);
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'XYZ');
});
test('fault: two depots delayed to tail, do not request completed base files again',async t=>{
  const {runtime,run,s,content,sent}=fixture(t,true);
  runtime.send=async(_,args)=>{
    const id=+args[6];sent.push(id);
    if(id!==2399831 && sent.filter(x=>x===id).length<4)return;
    fs.writeFileSync(path.join(content,'2399830_'+id+'_'+args[7]+'.chunk'),({2399831:'XYZ',2849450:'JKL',9999999:'RST'})[id]);
  };
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);
  assert.deepEqual(sent,[2399831,2849450,2849450,2849450,9999999,9999999,9999999,2849450,9999999]);
});

test('fault: corruption recurs during cache repair, stop without a write or retry loop',async t=>{
  const {runtime,run,s,work,content,sent,root}=fixture(t);
  runtime.send=async(_,args)=>{
    const id=+args[6];sent.push(id);
    if(id===2849450)fs.writeFileSync(path.join(work,'2399831',L.sha('XYZ')+'.chunk'),'BAD');
    if(sent.length===3)fs.writeFileSync(path.join(work,'2849450',L.sha('JKL')+'.chunk'),'BAD');
    fs.writeFileSync(path.join(content,'2399830_'+id+'_'+args[7]+'.chunk'),id===2399831?'XYZ':'JKL');
  };
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(s.diagnostic?.code,'ARK-3304');
  assert.deepEqual(sent,[2399831,2849450,2399831]);
  assert(!fs.existsSync(path.join(work,'started.json')));
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'AAA');
});

for(const [flag,damage] of [[54,'BAD'],[566,'C'],[566,null]]) {
  test('resume checks previously intact DLC after interrupted commit: '+(damage??'missing'),async t=>{
    const {root,file,s,run,work,runtime,sent}=missingState(t,flag);
    fs.unlinkSync(path.join(root,'dlc.bin'));
    t.mock.method(E,'commit',E.commit).mock.mockImplementationOnce(()=>{throw Error('interruption');});
    await run('scan');await run('start');await run('confirm-skip');
    assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'10');
    assert(fs.existsSync(path.join(work,'started.json')));
    const other=path.join(root,'unknown.bin');
    if(damage===null)fs.unlinkSync(other);else fs.writeFileSync(other,damage);
    runtime.active=runtime.steam=true;
    await run('scan');assert.equal(s.phase,'ready',s.message);
    await run('start');await run('confirm-skip');
    assert.equal(s.phase,'finished',s.message);
    assert.equal(fs.readFileSync(other,'utf8'),'CCC');
    assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'11');
    assert.deepEqual(sent.sort(),[2399831,2849450,9999999]);
  });
}
for(const mixed of [true,false])test('unchanged DLC modified after final hash check prevents commit, mixed='+mixed,async t=>{
  const {root,file,run,work}=missingState(t,566);
  if(mixed)fs.unlinkSync(path.join(root,'dlc.bin'));
  const verify=E.verifyNew;
  t.mock.method(E,'verifyNew',async(...args)=>{
    await verify(...args);
    fs.writeFileSync(path.join(root,'unknown.bin'),'BAD');
  });
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(E.verifyNew.mock.callCount(),1);
  assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'10');
  assert(fs.existsSync(path.join(work,'started.json')));
});

test('a second interruption keeps the same recovery plan and reuses a newly repaired DLC chunk',async t=>{
  const {root,file,s,run,work,runtime,sent}=missingState(t,54);
  const marker=path.join(work,'started.json'),other=path.join(root,'unknown.bin');
  fs.unlinkSync(path.join(root,'dlc.bin'));
  const stop=()=>{throw Error('before commit');};
  const commit=E.commit;
  let failures=2;
  t.mock.method(E,'commit',(...args)=>failures-- > 0 ? stop() : commit(...args));
  async function attempt(){
    runtime.active=runtime.steam=true;
    await run('scan');assert.equal(s.phase,'ready',s.message);
    await run('start');assert.equal(s.phase,'review',s.message);
    await run('confirm-skip');
  }
  await attempt();
  const original=fs.readFileSync(marker,'utf8');
  fs.unlinkSync(other);
  await attempt();
  assert.equal(fs.readFileSync(marker,'utf8'),original);
  assert.equal(fs.readFileSync(other,'utf8'),'CCC');
  fs.writeFileSync(other,'BAD');
  await attempt();
  assert.equal(s.phase,'finished',s.message);
  assert.equal(fs.readFileSync(other,'utf8'),'CCC');
  assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'11');
  assert.equal(sent.length,3);
  assert(!fs.existsSync(marker));
});

for(const fault of ['lost-cache','bad-cache','truncated-target','no-space','offline-both']){
  test('interrupted patch with '+fault+' preserves valid writes and only fetches missing blocks',async t=>{
    const {s,run,root,work,file,runtime,sent}=fixture(t);
    const target=path.join(root,main),marker=path.join(work,'started.json');
    const cache=path.join(work,'2399831',L.sha('XYZ')+'.chunk');
    const execute=async()=>{
      await run('scan');
      if(s.phase==='ready')await run('start');
      if(s.phase==='review')await run('confirm-skip');
    };
    t.mock.method(E,'commit',E.commit).mock.mockImplementationOnce(()=>{throw Error('simulated interruption');});
    await execute();
    assert.equal(fs.readFileSync(target,'utf8'),'XYZ');
    assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'10');
    assert(fs.existsSync(marker));
    if(fault==='bad-cache')fs.writeFileSync(cache,'BAD');
    if(fault==='lost-cache'||fault==='offline-both')fs.unlinkSync(cache);
    if(fault==='offline-both')fs.writeFileSync(target,'BAD');
    if(fault==='truncated-target')fs.writeFileSync(target,'X');
    if(fault==='no-space'){
      const stat=fs.statfsSync;
      const disk=t.mock.method(fs,'statfsSync',(p,...args)=>p===root?{bavail:0,bsize:4096}:stat(p,...args));
      await execute();
      assert.equal(s.diagnostic?.code,'ARK-2001');
      assert(fs.existsSync(marker));
      assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'10');
      disk.mock.restore();
    }
    await execute();
    if(fault==='offline-both'){
      assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'10');
      assert(fs.existsSync(marker));
      runtime.steam=runtime.active=true;
      await execute();
    }
    assert.equal(s.phase,'finished',s.message);
    assert.equal(fs.readFileSync(target,'utf8'),'XYZ');
    assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'JKL');
    assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'11');
    assert.equal(sent.length,fault==='offline-both'?3:2);
    assert(!fs.existsSync(marker));
  });
}
test('095 clean review needs no source reads, cancel costs no scan and hidden damage still heals',async t=>{
  const {s,run,root,sent}=fixture(t);
  const digest=t.mock.method(E,'digest');
  await run('scan');await run('start');
  assert.equal(s.phase,'review');assert.equal(digest.mock.callCount(),0);
  await run('cancel');assert.equal(digest.mock.callCount(),0);
  fs.writeFileSync(path.join(root,main),'XYZ');
  fs.writeFileSync(path.join(root,'dlc.bin'),'BAD');
  await run('start');await run('confirm-skip');
  assert.equal(s.phase,'finished',s.message);
  assert.deepEqual(sent,[2849450]);assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'JKL');
});
test('095 interrupted or short source is inspected before review',async t=>{
  const {s,run,root,sent}=fixture(t);
  fs.writeFileSync(path.join(root,main),'X');
  await run('scan');await run('start');
  assert.equal(s.phase,'review');assert.equal(s.repair.files,1);assert.deepEqual(sent,[]);
});
test('095 low latency transfer batches normal blocks, keeps one probe and one command at a time',async t=>{
  const {get,content}=fixture(t),g=get(),d=g.depots[0],downloads=new Map(),data=new Map(),sizes=[];
  const len=65536;
  for(let i=1;i<=55;i++){
    const b=Buffer.alloc(len,i),sha=L.sha(b);
    downloads.set(sha,{sha,file:'game',len,compressed:len});data.set(sha,b);
  }
  t.mock.method(E,'transferCapacity',()=>36);
  let busy=false,now=0;
  await downloader(g,[{downloads,d}],()=>{},async()=>{},n=>assert(n<=36),{
    now:()=>now,sleep:async ms=>{now+=ms},authenticate:async()=>{},send:async(_,args)=>{
      assert(!busy);busy=true;
      const batch=args.slice(7).filter((_,i)=>i%4===0);sizes.push(batch.length);
      for(const hash of batch){
        fs.writeFileSync(path.join(content,L.APP+'_'+d.id+'_'+hash+'.chunk'),data.get(hash));
        data.delete(hash);
      }
      now+=14;busy=false;
    }
  });
  assert.equal(sizes[0],1);assert(Math.max(...sizes)>=18);assert.equal(data.size,0);
});
for(const change of ['none','same-size','different-manifest','tampered-index','audit']){
  test('095 authenticated receipt across builds: '+change,async t=>{
    const {get,s,run,root,store}=fixture(t);
    await run('scan');await run('start');await run('confirm-skip');
    assert.equal(s.phase,'finished',s.message);
    const g=get(),resumeDir=profile(g.steam).resumeDir;
    const old=JSON.parse(fs.readFileSync(path.join(store,'2399831_200.manifest')));
    const next=JSON.parse(fs.readFileSync(path.join(store,'2399831_100.manifest')));
    if(change==='different-manifest')old.gid_manifest='300';
    if(change==='same-size')fs.writeFileSync(path.join(root,main),'BAD');
    if(change==='tampered-index'){
      const dir=path.join(resumeDir,'resume-v1');
      for(const name of fs.readdirSync(dir))if(name.endsWith('.json'))fs.appendFileSync(path.join(dir,name),'!');
    }
    const j=E.makeJob({id:2399831,old:old.gid_manifest,target:'100'},old,next);
    const spy=t.mock.method(E,'digest');
    const results=await E.repairSources(g,[j],()=>{},()=>{},{resumeDir,audit:change==='audit'});
    assert.equal(spy.mock.callCount(),change==='none'?0:1);
    assert.equal(results.skipped||0,change==='none'?3:0);
    assert.equal(results.files,change==='same-size'?1:0);
  });
}
test('095 increased repair budget requires fresh consent before first request',async t=>{
  const {s,run,root,store,file,text,sent,action}=fixture(t);
  for(const id of [100,200]){
    const p=path.join(store,'2399831_'+id+'.manifest'),m=JSON.parse(fs.readFileSync(p)),f=m.files[0];
    f.size=6;f.sha_content=L.sha((id===100?'AAA':'XYZ')+'ZZZ');
    f.chunks.push({offset:3,sha:L.sha('ZZZ'),cb_original:3,cb_compressed:3});
    fs.writeFileSync(p,JSON.stringify(m));
  }
  fs.writeFileSync(file,text.replace('"size" "3"','"size" "6"').replace('"SizeOnDisk" "9"','"SizeOnDisk" "12"'));
  fs.writeFileSync(path.join(root,main),'AAABAD');
  await run('scan');await run('start');
  assert.equal(s.totals.download,6);
  action('confirm-skip');
  for(let i=0;i<200 && s.totals.download===6;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(s.phase,'review',s.message);assert.equal(s.totals.download,9);
  assert.deepEqual(sent,[]);await run('cancel');assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'AAABAD');
});
test('095 transient sharing violation during parallel collection and one lost block',async t=>{
  t.mock.method(E,'transferCapacity',()=>36);
  const f=networkFaults(t,53,65536),busy=f.file(f.keys[2]),lost=f.keys[5];
  const read=fs.promises.readFile;
  let blocked=false;
  t.mock.method(fs.promises,'readFile',async(p,...args)=>{
    if(p===busy && !blocked){blocked=true;throw Object.assign(Error('in use'),{code:'EBUSY'});}
    return read(p,...args);
  });
  await f.run({send:batch=>{
    for(const hash of batch)if(hash!==lost || f.attempts.get(hash)>1)f.deliver(hash);
    f.advance(14);
  }});
  assert(blocked);
  for(const sha of f.keys)assert.equal(f.attempts.get(sha),sha===lost?2:1);
});

test('096 a short lock after Steam shutdown retries without redownloading or asking again',async t=>{
 const {root,s,sent,run}=fixture(t);
 const file=path.join(root,main);
 let fd;
 try{
  await run('scan');await run('start');
  fd=fs.openSync(file,'r+');
  const timer=setTimeout(()=>{fs.closeSync(fd);fd=undefined;},1400);
  try{await run('confirm-skip');}finally{clearTimeout(timer);}
  assert.equal(s.phase,'finished',s.message);
  assert.equal(fs.readFileSync(file,'utf8'),'XYZ');assert.equal(sent.length,2);
 }finally{if(fd!==undefined)fs.closeSync(fd);}
});
test('096 read-only target is named locally, original and manifest stay intact, retry offline',async t=>{
 const {root,s,run,sent,file,text}=fixture(t),p=path.join(root,'dlc.bin');
 fs.chmodSync(p,0o444);
 try{
  await run('scan');await run('start');await run('confirm-skip');
  assert.deepEqual(s.diagnostic,{stage:'准备写入',code:'ARK-4003'});
  assert.equal(s.writeFile,'dlc.bin');
  assert.equal(fs.readFileSync(file,'utf8'),text);
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'AAA');
 }finally{fs.chmodSync(p,0o666);}
 await run('scan');await run('start');if(s.phase==='review')await run('confirm-skip');
 assert.equal(s.phase,'finished',s.message);assert.equal(sent.length,2);assert(!s.writeFile);
});
test('096 cancel while waiting for writer leaves every source untouched',async t=>{
 const {root,s,run,action,file,text}=fixture(t);
 await run('scan');await run('start');
 const fd=fs.openSync(path.join(root,main),'r+');
 try{
  const finish=run('confirm-skip');
  for(let i=0;i<250 && s.busy && s.phase!=='locking';i++)await new Promise(r=>setTimeout(r,10));
  if(s.phase==='locking')action('cancel');
  await finish;
  assert.equal(s.diagnostic.code,'CANCELLED');assert.equal(fs.readFileSync(file,'utf8'),text);
  assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'AAA');
 }finally{fs.closeSync(fd);}
});

for(const failure of ['once','twice','steam','record','cache']){
 test('096 worker exits after first depot: '+failure,async t=>{
  const {root,s,run,file,text,sent,runtime,work}=fixture(t);
  const host=require('../src/writer'),real=host.launch;
  let child,interruptions=0;
  t.mock.method(host,'launch',()=>child=real());
  const write=E.writeJob;
  t.mock.method(E,'writeJob',async(...args)=>{
    await write(...args);
    if(args[1].d.id!==2399831 || (interruptions && failure!=='twice'))return;
    assert.equal(fs.readFileSync(path.join(root,main),'utf8'),'XYZ');
    const exited=require('node:events').once(child,'close');
    child.kill();await exited;interruptions++;
    if(failure==='steam')runtime.steam=true;
    if(failure==='record')fs.appendFileSync(file,' ');
    if(failure==='cache')fs.unlinkSync(path.join(work,'2849450',L.sha('JKL')+'.chunk'));
  });
  await run('scan');await run('start');await run('confirm-skip');
  assert.equal(sent.length,2);
  if(failure==='once'){
    assert.equal(interruptions,1);
    assert.equal(s.phase,'finished',s.message);
    assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'JKL');
    assert.equal(L.parse(fs.readFileSync(file,'utf8')).build,'11');
  }else{
    assert.equal(s.phase,'error');assert.equal(interruptions,failure==='twice'?2:1);
    assert.equal(fs.readFileSync(file,'utf8'),text+(failure==='record'?' ':''));
    assert(fs.existsSync(path.join(work,'started.json')));
    assert.equal(fs.readFileSync(path.join(root,'dlc.bin'),'utf8'),'BBB');
    if(failure==='steam')assert(runtime.steam);
  }
 });
}
