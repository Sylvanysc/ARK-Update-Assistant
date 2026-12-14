'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const E=require('../src/engine'),L=require('../src/local'),T=require('../src/layout');
const d={id:2399831,old:'1',target:'2',owner:2399830}, noop=()=>{};
const file=(filename,s)=>({filename,size:s.length,sha_content:L.sha(s),
  chunks:s.length?[{offset:0,sha:L.sha(s),cb_original:s.length,cb_compressed:s.length}]:[]});
function fixture(t,a,b) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ark-layout-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const g={root:path.join(root,'game'),work:path.join(root,'work')};
  fs.mkdirSync(g.root);fs.mkdirSync(g.work);
  const p=name=>path.join(g.root,name);
  const manifest=rows=>({files:Object.entries(rows).map(([n,s])=>file(n,s))});
  for(const [name,s] of Object.entries(a)) {
    fs.mkdirSync(path.dirname(p(name)),{recursive:true});fs.writeFileSync(p(name),s);
  }
  const j=E.makeJob(d,manifest(a),manifest(b)), jobs=[j];
  const fetch=async(_,sha)=>Buffer.from(Object.values(b).find(s=>L.sha(s)===sha));
  const prepare=(recover=false,id='plan')=>T.prepare(g,jobs,id,recover,E.digest,noop,noop);
  return {g,j,jobs,p,prepare,fetch};
}
test('mixed patch preserves personal files, stages new data and resumes between move batches',async t=>{
  const a={'old.dat':'abc','gone.dll':'obsolete','main.bin':'1','CAPS.txt':'same'};
  const b={'目录\\new.dat':'abc','new.dll':'new','main.bin':'2','caps.txt':'same','empty.txt':''};
  const {g,j,jobs,p,prepare,fetch}=fixture(t,a,b);
  assert.deepEqual([j.counts.added,j.counts.removed,j.counts.renamed],[2,1,2]);
  assert.equal(j.counts.download,4);
  assert.equal(j.counts.grow,3);
  assert.equal(j.counts.verify,11);
  const witness={d:{id:5,target:'7'},ownership:['unrelated.dat']};
  assert.deepEqual(T.manifestChecks(jobs,[witness]).map(c=>c.d.target),['2','1','7']);
  T.ownership(jobs,[witness]);
  fs.writeFileSync(p('unrelated.dat'),'mine');
  const inode=fs.statSync(p('old.dat'),{bigint:true}).ino;
  await E.prefetch(g,jobs,fetch,noop,noop);
  let tx=await prepare();
  await assert.rejects(T.prepare(g,jobs,'other',true,E.digest,noop,noop),/不匹配/);
  await T.stage(tx,g,E.cached,E.digest,noop);
  await E.writeJob(g,j,fetch,noop,false);
  await E.verifyNew(g,jobs,noop);
  let calls=0;
  await assert.rejects(T.install(tx,g,E.digest,noop,()=>{if(++calls===3) throw Error('power loss');}),/power loss/);
  assert(!fs.existsSync(p('gone.dll')) && !fs.existsSync(p('old.dat')));
  assert(!fs.existsSync(p('new.dll')));
  tx=await prepare(true);
  await T.stage(tx,g,E.cached,E.digest,noop);
  let lock=await T.install(tx,g,E.digest,noop,noop);
  try {
    lock.check();
    assert.throws(()=>fs.appendFileSync(p('new.dll'),'!'),/EBUSY|EPERM|EACCES/);
    for(const [name,s] of Object.entries(b)) assert.equal(fs.readFileSync(p(name),'utf8'),s);
    assert.equal(fs.statSync(p('目录\\new.dat'),{bigint:true}).ino,inode);
    assert(fs.readdirSync(g.root).includes('caps.txt'));
    assert.equal(fs.readFileSync(tx.entries.find(e=>e.r.kind==='removed').slot,'utf8'),'obsolete');
  } finally {await lock.close();}
  tx=await prepare(true);
  lock=await T.install(tx,g,E.digest,noop,noop);
  await lock.close();
  await T.cleanup(tx,E.digest);
  assert(!fs.existsSync(tx.dir));
  assert.equal(fs.readFileSync(p('unrelated.dat'),'utf8'),'mine');
});
test('remove-only, add-only and pure rename work without an in-place writer',async t=>{
  for(const [a,b] of [[{a:'A'},{}],[{},{b:'B'}],[{a:'A'},{b:'A'}]]) {
    const {g,jobs,j,p,prepare,fetch}=fixture(t,a,b);
    const guard=await E.guardFiles(g,jobs);
    await E.prefetch(g,jobs,fetch,noop,noop);
    const tx=await prepare();
    await T.stage(tx,g,E.cached,E.digest,noop);
    await E.writeJob(g,j,fetch,noop,false,guard);
    const l=await T.install(tx,g,E.digest,noop,noop);
    await l.close();await guard.close();
    await T.cleanup(tx,E.digest);
    assert(!fs.existsSync(p('a')));
    if(b.b)assert.equal(fs.readFileSync(p('b'),'utf8'),b.b);
  }
});
test('refuse tampered source, existing destinations, overlapping DLC and protected paths',async t=>{
  const {g,jobs,p,prepare}=fixture(t,{a:'A'},{b:'A'});
  fs.writeFileSync(p('a'),'B');
  await assert.rejects(prepare(),/身份/);
  fs.writeFileSync(p('b'),'mine');
  assert.throws(()=>T.preflight(g,jobs,false),/已被占用/);
  assert.throws(()=>T.ownership(jobs,[{ownership:['a']}]),/归属/);
  for(const s of ['ShooterGame\\Saved\\player.ark','Mods\\test','..\\bad','x:stream','extra.ark','GameUserSettings.ini']) {
    assert.throws(()=>E.makeJob(d,{files:[file(s,'a')]},{files:[]}));
    assert.throws(()=>E.makeJob(d,{files:[]},{files:[file(s,'b')]}));
  }
  assert.equal(fs.readFileSync(p('b'),'utf8'),'mine');
});
test('a collision after preflight is never overwritten, staging recovery verifies file identity',async t=>{
  const {g,jobs,p,prepare,fetch}=fixture(t,{a:'A'},{b:'B'});
  await E.prefetch(g,jobs,fetch,noop,noop);
  const tx=await prepare();
  await T.stage(tx,g,E.cached,E.digest,noop);
  fs.writeFileSync(p('b'),'USER');
  await assert.rejects(T.install(tx,g,E.digest,noop,noop),/已被占用/);
  assert.equal(fs.readFileSync(p('b'),'utf8'),'USER');
  assert.equal(fs.readFileSync(p('a'),'utf8'),'A');
  fs.unlinkSync(p('b'));
  const staged=tx.entries.find(e=>e.r.kind==='added').slot;
  fs.renameSync(staged,staged+'.saved');
  fs.writeFileSync(staged,'B');
  await assert.rejects(prepare(true),/身份/);
});
test('ambiguous duplicate hashes never infer a rename',()=>{
  const j=E.makeJob(d,{files:[file('a','x'),file('b','x')]},{files:[file('c','x')]});
  assert.deepEqual([j.counts.renamed,j.counts.removed,j.counts.added],[0,2,1]);
});
test('offline controller rejects forged old metadata then commits a real mixed transaction',async t=>{
  const {g,p,fetch}=fixture(t,{a:'1',b:'2',c:'3'},{a:'4',d:'2',e:'5'});
  const base=path.dirname(g.root);
  const cfg=p('ShooterGame/Saved/Config/Windows');
  fs.mkdirSync(cfg,{recursive:true});
  for(const name of ['GameUserSettings.ini','Input.ini','Engine.ini','Game.ini','Scalability.ini'])
    fs.writeFileSync(path.join(cfg,name),'[Fixture]\r\nPreserve='+name+'\r\n');
  function settings(){
    return fs.readdirSync(cfg).sort().map(name=>{
      const f=path.join(cfg,name);
      const {ino,mtimeNs}=fs.statSync(f,{bigint:true});
      return [name,ino,mtimeNs,require('node:crypto').hash('sha256',fs.readFileSync(f))];
    });
  }
  const original=settings();
  const text='"AppState" {\n"appid" "2399830"\n"installdir" "ARK"\n"buildid" "10"\n"TargetBuildID" "11"\n"StateFlags" "550"\n"SizeOnDisk" "3"\n"BytesToStage" "3"\n"BytesToDownload" "2"\n"InstalledDepots" {\n"2399831" { "manifest" "1" "size" "3" }\n}\n}';
  Object.assign(g,L.parse(text),{text,steam:base,apps:base,file:path.join(base,'test.acf'),free:10*2**30});
  fs.writeFileSync(g.file,text);
  fs.mkdirSync(path.join(base,'downloading'));
  fs.mkdirSync(path.join(base,'depotcache'));
  const delta=path.join(base,'downloading','depot_2399831_1_2.delta');
  fs.writeFileSync(delta,'test');
  const manifests={
    1:{files:[file('a','1'),file('b','2'),file('c','3')],depot_id:d.id,gid_manifest:'1'},
    2:{files:[file('a','4'),file('d','2'),file('e','5')],depot_id:d.id,gid_manifest:'2'}
  };
  for(const [id,m] of Object.entries(manifests))
    fs.writeFileSync(path.join(base,'depotcache','2399831_'+id+'.manifest'),JSON.stringify(m));
  const net=require('../src/connection'),network=require('../src/network');
  const mock=(lib,k,fn)=>t.mock.method(lib,k,fn);
  mock(require('steam-user/components/content_manifest.js'),'parse',buf=>JSON.parse(buf));
  mock(L,'running',()=>({game:false,steam:false}));
  mock(L,'client',()=>({game:false,steam:false}));
  mock(L,'locate',()=>g);
  mock(network,'resolveRoute',()=>({label:'fixture'}));
  mock(network,'activate',()=>({close(){}}));
  mock(net,'metadata',async()=>({2399830:{appinfo:{depots:{branches:{public:{buildid:'11'}},2399831:{manifests:{public:{gid:'2'}}}}}}}));
  mock(net,'downloader',()=>fetch);
  let forged=true;
  mock(net,'signIn',async()=>({
    getContentServers:async()=>({servers:[{Host:'example.invalid',https_support:'mandatory'}]}),
    getRawManifest:async(owner,id,target)=>({manifest:Buffer.from(JSON.stringify(
      forged && target==='1'?{...manifests[1],files:[file('rogue','1')]}:manifests[target]))}),
  }));
  const profile=require('../src/profile').profile(base), received=[];
  const counter=require('../src/metrics').counter(profile,async data=>received.push(data),async()=>({total:0,updated:1797231496}));
  const c=require('../src/controller').create(profile,'zh-CN',counter);
  const until=async fn=>{
    for(let i=0;i<1500;i++){if(fn()) return; await new Promise(r=>setTimeout(r,10));}
    assert.fail(c.state.message);
  };
  c.action('notice-once');
  for (const attempt of [1,2]) {
    c.action('scan');await until(()=>!c.state.busy);
    assert.equal(c.state.phase,'ready',c.state.message);
    assert.equal(c.state.totals.renamed,1);
    c.action('start');await until(()=>c.state.phase==='review'||!c.state.busy);
    c.action('confirm-skip');await until(()=>!c.state.busy);
    assert.deepEqual(settings(),original,'patch attempt must not rewrite user settings');
    if(attempt===1){
      assert.equal(received.length,0);
      assert.equal(c.state.phase,'error');
      assert.match(c.state.message,/在线目标清单/);
      assert.equal(fs.readFileSync(g.file,'utf8'),text);
      assert.equal(fs.readFileSync(p('c'),'utf8'),'3');
      assert(!fs.existsSync(p('e')));
      forged=false;
    }
  }
  assert.equal(c.state.phase,'finished',c.state.message);
  await until(()=>received.length===1);
  assert.deepEqual(Object.keys(received[0]),['id']);
  assert.equal(L.parse(fs.readFileSync(g.file,'utf8')).build,'11');
  assert.equal(fs.readFileSync(p('a'),'utf8'),'4');
  assert.equal(fs.readFileSync(p('d'),'utf8'),'2');
  assert.equal(fs.readFileSync(p('e'),'utf8'),'5');
  for (const x of [delta,p('b'),p('c'),path.join(g.work,'layout.json'),path.join(g.work,'started.json')])
    assert(!fs.existsSync(x));
});
