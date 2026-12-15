'use strict';
const test=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const L=require('../src/local'),E=require('../src/engine'),T=require('../src/layout');
const {codeOf}=require('../src/diagnostics');
const text='"appid" "2399830" "installdir" "ARK" "buildid" "10" "StateFlags" "6" "TargetBuildID" "11" "SizeOnDisk" "0" "InstalledDepots" { "2399831" { "manifest" "1" "size" "0" } }';
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ark-stability-'));
  t.after(()=>{if(path.dirname(dir)===path.resolve(os.tmpdir()) && path.basename(dir).startsWith('ark-stability-')) fs.rmSync(dir,{recursive:true,force:true});});
  const p=(...parts)=>path.join(dir,...parts);
  function put(file,data=''){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data);}
  function lib(name,acf=text){
    const apps=p(name,'steamapps'),root=path.join(apps,'common','ARK'),file=path.join(apps,'appmanifest_2399830.acf');
    put(file,acf);put(path.join(root,'ShooterGame','Binaries','Win64','ArkAscended.exe'));
    return {...L.parse(text),text,file,apps,root,steam:dir,work:path.join(apps,'.ark-update-assistant','2399830','10-11')};
  }
  return {dir,lib,p,put};
}
test('skip broken libraries, allow only a matching Steam root and require choice for duplicates',t=>{
  const {dir,lib,p,put}=fixture(t);
  lib('','bad');const second=lib('second');
  put(p('steamapps','libraryfolders.vdf'),'"path" "'+p('second')+'" "path" "'+p('third')+'"');
  assert.equal(L.locate({steam:dir})?.root,second.root);
  lib('third');
  assert.throws(()=>L.locate({steam:dir}),e=>codeOf(e)==='ARK-1004' && e.choices.length===2);
  assert.equal(L.locate({steam:dir,selected:second.root}).root,second.root);
  assert.throws(()=>L.locate({steam:dir,selected:p('second')}),e=>codeOf(e)==='ARK-1005');
  assert.throws(()=>L.locate({steam:dir,selected:p('steamapps','common','ARK')}),e=>codeOf(e)==='ARK-1003');
});
test('pending public, missing delta, missing manifest and duplicate targets are distinct',t=>{
  const {lib,put}=fixture(t),g=lib('one');
  const check=(game,code)=>assert.throws(()=>E.localPlan(game),e=>codeOf(e)===code);
  check({...g,target:'10'},'ARK-1101');
  check(g,'ARK-1102');
  put(path.join(g.apps,'downloading','depot_2399831_1_2.delta'));check(g,'ARK-1103');
  put(path.join(g.apps,'downloading','depot_2399831_1_3.delta'));check(g,'ARK-1104');
});
test('resume charges only unallocated growth, keeps margin and rejects a different plan',async t=>{
  const {lib,put}=fixture(t),g=lib('one'),noop=()=>{};
  const data=Buffer.alloc(8*1024**2,42),size=data.length,sha=L.sha(data);
  const jobs=[E.makeJob({...g.depots[0],target:'2'},{files:[]},{files:[{filename:'new.bin',size,sha_content:sha,chunks:[{offset:0,sha,cb_original:size,cb_compressed:size}]}]})];
  const plan={jobs,totals:E.summarize(jobs)},id=JSON.stringify(jobs.map(j=>[j.d.id,j.d.old,j.d.target,j.sourceHash,j.targetHash]));
  await E.prefetch(g,jobs,async()=>data,noop,noop);
  const tx=await T.prepare(g,jobs,id,false,E.digest,noop,noop);
  put(path.join(g.work,'started.json'),id);
  assert.equal((await E.space(g,plan,true)).needed,256*2**20+size);
  await T.stage(tx,g,E.cached,E.digest,noop);
  assert.equal((await E.space(g,plan,true)).needed,256*2**20);
  const guard=await T.install(tx,g,E.digest,noop,noop);await guard.close();
  assert.equal((await E.space(g,plan,true)).needed,256*2**20);
  put(path.join(g.work,'started.json'),'other');
  await assert.rejects(E.space(g,plan,true),e=>codeOf(e)==='ARK-2002');
});
test('history protects open jobs, unrecognized files, changed data and active locks',async t=>{
  const {lib,put}=fixture(t),g=lib('one'),base=path.dirname(g.work);
  const data='complete',hash=L.sha(data),chunk=id=>path.join(base,id,'2399831',hash+'.chunk');
  for(const id of ['8-9','9-10','10-11','1-2']){
    put(chunk(id),data);
    if(id!=='1-2')put(path.join(base,id,'appmanifest.backup'),text.replace('"10"','"'+id.split('-')[0]+'"').replace('"11"','"'+id.split('-')[1]+'"'));
  }
  put(path.join(base,'8-9','started.json'),'[]');
  const bad=path.join(base,'9-10','2399831',L.sha('other')+'.chunk');put(bad,'private');
  const cache=require('../src/history');
  const preview=await cache.inspect(g);
  assert.equal(preview.bytes,8);
  put(path.join(base,'update.instance'),String(process.pid));
  await assert.rejects(cache.clean(g,preview));fs.unlinkSync(path.join(base,'update.instance'));
  put(chunk('9-10'),'modified');
  assert.equal((await cache.clean(g,preview)).removed,0);
  put(chunk('9-10'),data);
  assert.equal((await cache.clean(g,await cache.inspect(g))).removed,8);
  assert(!fs.existsSync(chunk('9-10')));
  for(const file of [bad,chunk('8-9'),chunk('10-11'),chunk('1-2')])assert(fs.existsSync(file));
});
test('terminal permits reopen while paused, never exits a running update or consumes login commands',()=>{
  const command=require('../src/main').command;
  assert.equal(command('r',{busy:true,phase:'download'}),'reopen');
  assert.equal(command('q',{busy:true,phase:'patch'}),null);
  assert.equal(command('s',{busy:true,phase:'auth'}),null);
  assert.equal(command('Q',{busy:false}),'quit');
});
test('scan exposes preparation steps, native selection and preview before cleanup', async t=>{
  const {dir,lib}=fixture(t),g=lib('one');
  t.mock.method(L,'client',()=>({steam:false,game:false}));
  t.mock.method(L,'locate',opts=>{
    if(opts?.selected) return g;
    throw Object.assign(Error('multiple'),{code:'ARK-1004',choices:[g.root,'other']});
  });
  const c=require('../src/controller').create(require('../src/profile').profile(dir),'en');
  const run=async key=>{c.action(key);while(c.state.busy) await new Promise(r=>setTimeout(r,10));};
  await run('scan-legacy');
  assert.equal(c.state.choices.length,2);
  assert.throws(()=>c.action('select-0'));
  c.action('notice-once');
  await run('select-0');
  assert.equal(c.state.diagnostic.code,'ARK-1102');
  assert.equal(c.state.prep.target,true);
  assert.throws(()=>c.action('cache-clean'));
  await run('cache-scan');
  assert.equal(c.state.history.bytes,0);
  assert.throws(()=>c.action('cache-clean'));
  t.mock.method(require('../src/backup'),'choose',async()=>g.root);
  await run('pick-game');
  assert.equal(c.state.install.build,'10');
  assert.equal(c.state.diagnostic.code,'ARK-1102');
});
test('cleanup failures do not suppress independent cleanup steps',async ()=>{
  const ran=[];
  const ok=await E.finishCleanup([()=>{throw Error('busy')},async()=>{ran.push(1);throw Error('locked')},()=>ran.push(2)]);
  assert.equal(ok,false);
  assert.deepEqual(ran,[1,2]);
});
test('redirected Steam libraries retain the bilingual redirect diagnosis',t=>{
  const {dir,lib,p,put}=fixture(t);
  lib('physical');
  fs.symlinkSync(p('physical'),p('redirect'),'junction');
  put(p('steamapps','libraryfolders.vdf'),'"path" "'+p('redirect')+'"');
  assert.throws(()=>L.locate({steam:dir}),e=>codeOf(e)==='INSTALL_REDIRECT');
});
test('growth credit is limited to actual allocation and the unchanged safety margin',async t=>{
  const {lib,put}=fixture(t),g=lib('one'),mb=2**20;
  const manifest=n=>{
    const data=Buffer.alloc(n,42),sha=L.sha(data);
    return {files:[{filename:'data.bin',size:n,sha_content:sha,chunks:[{offset:0,sha,cb_original:n,cb_compressed:n}]}]};
  };
  const jobs=[E.makeJob({...g.depots[0],target:'2'},manifest(mb),manifest(2*mb))];
  const plan={jobs,totals:E.summarize(jobs)};
  put(path.join(g.work,'started.json'),E.identityOf(plan));
  const bin=path.join(g.root,'data.bin');
  put(bin,Buffer.alloc(mb,42));
  assert.equal((await E.space(g,plan,true,true)).needed,256*2**20+mb);
  put(bin,Buffer.alloc(2*mb,42));
  assert.equal((await E.space(g,plan,true,true)).needed,256*2**20);
  assert.equal((await E.space(g,plan,false,true)).needed,256*2**20+mb);
  assert.equal((await E.space(g,plan,true)).needed,256*2**20+2*mb);
});
test('a scan with an unknown internal failure never exposes private text and has a scan-specific code',()=>{
  const {diagnostic}=require('../src/diagnostics');
  assert.deepEqual(diagnostic('scan',Error('private-test-data')),{stage:'检测安装',code:'ARK-1099'});
});
test('picker shows validated roots immediately and does not re-enumerate processes on manual selection',async t=>{
  const {lib,dir}=fixture(t),g=lib('one');
  let processes=0,locations=0;
  t.mock.method(L,'client',()=>{processes++;return {steam:false,game:false};});
  t.mock.method(L,'locate',opts=>{locations++;if(opts.selected)assert.equal(opts.selected,g.root);return g;});
  const c=require('../src/controller').create(require('../src/profile').profile(dir),'zh-CN');
  const run=async key=>{c.action(key);while(c.state.busy) await new Promise(r=>setTimeout(r,5));};
  c.action('notice-once');
  await run('scan');
  assert.equal(c.state.gameRoot,g.root);
  await run('use-current');
  assert.equal(2,locations);
  assert.equal(1,processes);
  assert.equal(c.state.manual,true);
  let cancel;
  t.mock.method(require('../src/backup'),'choose',()=>new Promise(r=>cancel=r));
  const pending=run('pick-game');
  assert.equal(c.state.picking,true);
  cancel('');
  await pending;
  assert.equal(c.state.picking,false);
  assert.equal(c.state.gameRoot,g.root);
  assert.equal(locations,2);
});
