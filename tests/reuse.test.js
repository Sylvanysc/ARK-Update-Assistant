'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const E=require('../src/engine'),L=require('../src/local'),T=require('../src/layout'),D=require('../src/desktop');
const d={id:2399831,old:'1',target:'2'},noop=()=>{};
function manifest(rows){
  return {files:Object.entries(rows).map(([filename,data])=>({
    filename,size:data.length,sha_content:L.sha(data),chunks:[...data].map((b,offset)=>({
      offset,sha:L.sha(b),cb_original:1,cb_compressed:1
    }))
  }))};
}
function fixture(t,old,next,partial=false){
  const apps=fs.mkdtempSync(path.join(os.tmpdir(),'ark-reuse-'));
  t.after(()=>fs.rmSync(apps,{recursive:true,force:true}));
  const g={apps,root:path.join(apps,'game'),work:path.join(apps,'work'),durable:true,partial};
  const stage=path.join(apps,'downloading','2399830');
  for(const p of [g.root,g.work,stage])fs.mkdirSync(p,{recursive:true});
  const put=(name,data)=>fs.writeFileSync(path.join(stage,name),data);
  for(const [name,data] of Object.entries(old))fs.writeFileSync(path.join(g.root,name),data);
  const job=()=>D.repairJob(g,d,manifest(old),manifest(next));
  const j=job(),jobs=[j],net=[];
  const fetch=async(_,sha)=>{
    const c=[...Object.values(next).join('')].find(x=>L.sha(x)===sha);
    net.push(c);return Buffer.from(c);
  };
  async function run(){
    await E.prefetch(g,jobs,fetch,noop,noop);
    const tx=await T.prepare(g,jobs,'test',false,E.digest,noop,noop);
    await T.stage(tx,g,E.cached,E.digest,noop);
    await E.writeJob(g,j,fetch,noop,false);
    await E.verifyNew(g,jobs,noop);
    const lock=await T.install(tx,g,E.digest,noop,noop);
    await lock?.close();
    for(const [file,data] of Object.entries(next))assert.equal(fs.readFileSync(path.join(g.root,file),'utf8'),data);
    return net.sort().join('');
  }
  return {g,j,jobs,put,job,stage,run,inspect:()=>E.repairSources(g,jobs,noop,noop)};
}
test('300 seeded multi-file layouts download only distinct absent blocks',()=>{
  let seed=256;
  function pick(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/2**32*n);}
  const file=()=>Array.from({length:8+pick(30)},()=>String.fromCharCode(65+pick(26))).join('');
  for(let i=0;i<300;i++){
    const before={a:file(),b:file(),gone:file()};
    const after={a:file(),b:i%2?before.b:file(),added:file(),c:file()};
    const j=E.makeJob(d,manifest(before),manifest(after));
    const old=new Set(Object.values(before).join(''));
    const missing=new Set([...Object.values(after).join('')].filter(c=>!old.has(c)).map(c=>L.sha(c)));
    assert.deepEqual(new Set(j.downloads.keys()),missing);
    assert.equal(j.counts.cache,missing.size);
    assert.equal(j.counts.download,missing.size);
  }
});
test('new file reuses retained and changing files before in-place writes',async t=>{
  const {j,inspect,run}=fixture(t,{a:'abc',b:'def'},{a:'abc',b:'hij',c:'abcdefg'});
  assert.equal(j.counts.download,4);
  await inspect();
  assert.equal(j.counts.cache,4);
  assert.equal(await run(),'ghij');
});
test('rename plus edit and outgoing source for an in-place change',async t=>{
  const {j,inspect,run}=fixture(t,{a:'abc',x:'123'},{b:'abz',x:'12c'});
  assert.equal(j.counts.download,1);
  await inspect();
  assert.equal(j.counts.cache,1);
  assert.equal(await run(),'z');
});
test('partial Steam update reuses staged chunks without making an extra cache',async t=>{
  const {j,g,jobs,put,stage,inspect,run}=fixture(t,{a:'abc'},{a:'axz',b:'yx'},true);
  put('a','ax!');put('b','y');
  await inspect();
  assert.equal(j.counts.download,1);
  assert.equal(j.counts.cache,1);
  assert.equal((await E.space(g,{jobs,totals:E.summarize(jobs)},false)).journalBytes,0);
  assert.equal(await run(),'z');
  assert.equal(fs.readFileSync(path.join(stage,'a'),'utf8'),'ax!');
});
test('Steam staging checkpoint is invalidated on same-length replacement',async t=>{
  const {g,j,put,jobs,run}=fixture(t,{a:'abc'},{a:'xyz'},true);
  const inspect=()=>E.repairSources(g,jobs,noop,noop,{resumeDir:path.join(g.apps,'profile')});
  put('a','xyz');
  assert.equal((await inspect()).staged,3);
  assert.equal((await inspect()).skipped,6);
  put('a','x?z');
  assert.equal((await inspect()).staged,2);
  assert.equal(j.counts.download,1);
  assert.equal(await run(),'y');
});
test('inactive Steam staging is ignored unless takeover was approved',async t=>{
  const {j,put,inspect,run}=fixture(t,{a:'abc'},{a:'xbc'});
  put('a','xbc');
  await inspect();
  assert.equal(j.counts.download,1);
  assert.equal(await run(),'x');
});
test('alternate staged offsets, duplicate targets and invalidated input',async t=>{
  const {j,g,jobs,put,inspect}=fixture(t,{a:'abc'},{a:'xzz'},true);
  put('a','zzx');
  assert.equal((await inspect()).staged,2);
  assert.equal(j.counts.download,0);
  put('a','XXX!');
  assert.throws(()=>require('../src/reuse').validate(g,jobs),{code:'ARK-3303'});
  assert.throws(()=>E.cached(g,j,j.plan.files[0].ops[0]),{code:'ARK-3303'});
  await inspect();
  assert.equal(j.counts.download,2);
  assert.equal(fs.readFileSync(path.join(g.root,'a'),'utf8'),'abc');
});
test('damaged retained copy source is checked before accounting',async t=>{
  const {j,g,inspect,run}=fixture(t,{a:'abc'},{a:'abc',b:'abz'});
  fs.writeFileSync(path.join(g.root,'a'),'axc');
  await inspect();
  assert.equal(j.counts.download,2);
  fs.writeFileSync(path.join(g.root,'a'),'abc');
  await inspect();
  assert.equal(await run(),'bz');
});
for(const added of [true,false])test('bad first donor, valid duplicate, added='+added,async t=>{
  const before={a:'abc',b:'abc',...(!added?{x:'123'}:{})};
  const {g,j,inspect,jobs}=fixture(t,before,{...before,x:'abc'});
  fs.writeFileSync(path.join(g.root,'a'),'!!!');
  await inspect();
  assert.equal(j.counts.download,0);
  assert.equal(j.counts.cache,0);
  const tx=await T.prepare(g,jobs,'test',false,E.digest,noop,noop);
  await T.stage(tx,g,E.cached,E.digest,noop);
  await E.writeJob(g,j,()=>assert.fail('unexpected fallback'),noop,false);
  await E.verifyNew(g,jobs,noop);
  const lock=await T.install(tx,g,E.digest,noop,noop);
  await lock?.close();
  assert.equal(fs.readFileSync(path.join(g.root,'x'),'utf8'),'abc');
});
test('donor fallback survives restart without a second download',async t=>{
  const {g,job,jobs,inspect}=fixture(t,{a:'abc',b:'abc',x:'123'},{a:'abc',b:'abc',x:'abc'});
  fs.writeFileSync(path.join(g.root,'a'),'!!!');
  await inspect();
  const identity=E.identityOf({jobs});
  fs.writeFileSync(path.join(g.work,'started.json'),identity);
  fs.writeFileSync(path.join(g.root,'x'),'a23');
  const resumed=job();
  await E.repairSources(g,[resumed],noop,noop,{recover:true});
  assert.equal(E.identityOf({jobs:[resumed]}),identity);
  assert.equal(resumed.counts.download,0);
  await E.writeJob(g,resumed,()=>assert.fail('late request'),noop,true);
  await E.verifyNew(g,[resumed],noop);
});
test('both donors damaged, staged match and repeated target need one distinct request',async t=>{
  const {g,j,put,inspect}=fixture(t,{a:'abc',b:'abc',x:'123'},{a:'abc',b:'abc',x:'abbc'},true);
  for(const file of ['a','b'])fs.writeFileSync(path.join(g.root,file),'a!!');
  put('x','!!!c');
  await inspect();
  assert.deepEqual([...j.downloads.keys()],[L.sha('b')]);
  assert.equal(j.counts.cache,1);
  fs.writeFileSync(path.join(g.root,'b'),'abc');
  await inspect();
  assert.equal(j.counts.download,0);
});
test('audit stamp rejects a replacement before writes',async t=>{
  const {g,jobs}=fixture(t,{a:'abc',b:'def'},{a:'abc',b:'ghi'});
  await E.repairSources(g,jobs,noop,noop,{audit:true});
  fs.writeFileSync(path.join(g.root,'a'),'bad');
  assert.throws(()=>require('../src/reuse').validate(g,jobs),{code:'ARK-3303'});
});
test('sparse staged tail probe skips unrelated ranges, including when another file is absent',async t=>{
  const {put,inspect,j}=fixture(t,{a:'abcdefgh',b:'1'},{a:'abcdefgZ',b:'2'},true);
  put('a','abcdefgZ');
  const read=fs.readSync;
  let bytes=0;
  t.mock.method(fs,'readSync',(...args)=>{const n=read(...args);bytes+=n;return n;});
  await inspect();
  assert.equal(j.counts.download,1);
  assert.equal(bytes,1);
});
test('misplaced chunks in a damaged archive survive resume and a cycle',async t=>{
  const {j,g,jobs,run}=fixture(t,{a:'abcde'},{a:'abcdf'});
  fs.writeFileSync(path.join(g.root,'a'),'badc?');
  for(const again of [false,true]){
    const result=await E.repairSources(g,jobs,noop,noop,{resumeDir:path.join(g.apps,'profile')});
    assert.equal(!!result.skipped,again);
    assert.equal(j.counts.download,1);
    assert.equal(j.counts.cache,1);
    assert((await E.space(g,{jobs,totals:E.summarize(jobs)},false)).journalBytes>0);
  }
  assert.equal(await run(),'f');
});
test('completed addition can survive loss of the original data after a write interruption',async t=>{
  const {g,jobs,job,inspect}=fixture(t,{a:'abc'},{a:'xyz',b:'ab'});
  await inspect();
  const id=E.identityOf({jobs});
  const first=await T.prepare(g,jobs,id,false,E.digest,noop,noop);
  fs.writeFileSync(path.join(g.work,'started.json'),id);
  await T.stage(first,g,E.cached,E.digest,noop);
  fs.writeFileSync(path.join(g.root,'a'),'xyz');
  const resumed=job(),plan={jobs:[resumed]};
  await E.repairSources(g,plan.jobs,noop,noop,{recover:true});
  assert.equal(await T.resumeAdditions(g,plan,noop),2);
  assert.equal(resumed.downloads.has(L.sha('a')),false);
  const tx=await T.prepare(g,plan.jobs,id,true,E.digest,noop,noop);
  await T.stage(tx,g,()=>assert.fail('unexpected cache read'),E.digest,noop);
  const lock=await T.install(tx,g,E.digest,noop,noop);
  await lock.close();
  assert.equal(fs.readFileSync(path.join(g.root,'b'),'utf8'),'ab');
});

test('staging can lend a displaced block to a different file with no staging data',async t=>{
  const {j,put,inspect,run}=fixture(t,{a:'abcd',b:'e'},{a:'bcda',b:'z'},true);
  put('a','zcda');
  await inspect();
  assert.equal(j.counts.download,0);
  assert.equal(j.counts.cache,0);
  assert.equal(await run(),'');
});
for(const [label,gaps,bad] of [
  ['two shifts',[[0,4096],[8,61440]],[]],
  ['cumulative shifts',[[0,4096],[8,4096],[22,4096]],[]],
  ['long damaged prefix and damaged last block',[[0,4096]],[...Array.from({length:25},(_,i)=>i),31]],
  ['five damaged samples',[[0,4096]],[0,7,15,24,31]],
  ['three shifts and scattered damage',[[0,4096],[9,61440],[18,4096]],[2,9,19,31]]
]){
  test('staged blocks: '+label+' only reserve and fetch irrecoverable blocks',async t=>{
    const {g,put}=fixture(t,{},{},true);
    const n=128*1024,parts=[],blocks=Array.from({length:32},(_,i)=>Buffer.alloc(n,i+1));
    const chunks=blocks.map((b,i)=>{
      for(const [start,gap] of gaps)if(start===i)parts.push(Buffer.alloc(gap));
      parts.push(bad.includes(i)?Buffer.alloc(n):b);
      return {offset:i*n,sha:L.sha(b),cb_original:n,cb_compressed:n};
    });
    const data=Buffer.concat(blocks);
    const j=E.makeJob(d,{files:[]},{files:[{filename:'z',size:data.length,sha_content:L.sha(data),chunks}]});
    put('z',Buffer.concat(parts));
    const jobs=[j],read=fs.readSync;
    let volume=0;
    t.mock.method(fs,'readSync',(...args)=>{const bytes=read(...args);volume+=bytes;return bytes;});
    await E.repairSources(g,jobs,noop,noop);
    assert(volume<=data.length+((bad.length+gaps.length)*6*n),'re-read matched ranges: '+volume);
    assert.equal(j.counts.download,bad.length*n);
    assert.equal(j.counts.cache,bad.length*n);
    assert.equal((await E.space(g,{jobs,totals:E.summarize(jobs)},false)).needed,256*2**20+data.length+bad.length*n);
    for(const [hash,ref] of j.refs)assert.equal(L.sha(E.cached(g,j,ref.op)),hash);
  });
}

test('recovery uses intact checkpoints, rescans same-size replacements and keeps the original identity',async t=>{
  const {g,job,jobs}=fixture(t,{a:'abc',b:'def',c:'xyz'},{a:'abc',b:'def',c:'zyx'});
  const opts={audit:true,resumeDir:path.join(g.apps,'profile')};
  await E.repairSources(g,jobs,noop,noop,opts);
  const id=E.identityOf({jobs});
  fs.writeFileSync(path.join(g.work,'started.json'),id);
  fs.writeFileSync(path.join(g.root,'b'),'d!f');
  const resumed=job();
  const stats=await E.repairSources(g,[resumed],noop,noop,{...opts,recover:true});
  assert.equal(stats.skipped,3);
  assert.equal(E.identityOf({jobs:[resumed]}),id);
  assert.equal(resumed.counts.download,1);
  assert.equal(resumed.counts.grow,0);
  assert.deepEqual([...resumed.downloads.keys()],[L.sha('e')]);
});
test('recovery keeps protected configuration out of missing-file rebuilds',async t=>{
  const {g,jobs}=fixture(t,{'GameUserSettings.ini':'cfg',b:'b'},{'GameUserSettings.ini':'cfg',b:'c'});
  fs.writeFileSync(path.join(g.work,'started.json'),E.identityOf({jobs}));
  fs.unlinkSync(path.join(g.root,'GameUserSettings.ini'));
  await assert.rejects(E.repairSources(g,jobs,noop,noop,{recover:true,audit:true}),{code:'ARK-4001'});
});

for(const [label,first,second,extra,net] of [
  ['both complete','xy','yx',false,''],
  ['first incomplete','?y','yx',false,'x'],
  ['second incomplete','xy','y?',false,'x'],
  ['both incomplete','?y','y?',false,'x'],
  ['pending addition also needs x','xy','yx',true,'x']
]){
  test('cache loss on resume, duplicate destinations: '+label,async t=>{
    const next={a:'xy',b:'yx'};
    if(extra)next.other='x';
    const {g,jobs,j}=fixture(t,{a:'ab',b:'cd'},next);
    fs.writeFileSync(path.join(g.root,'a'),first);
    fs.writeFileSync(path.join(g.root,'b'),second);
    await require('../src/reuse').alreadyWritten(g,jobs,noop);
    assert.equal(j.counts.download,net.length);
    assert.equal(j.counts.cache,net.length);
    const calls=[];
    await E.prefetch(g,jobs,async(_,hash)=>{
      assert.equal(hash,L.sha('x'));
      calls.push('x');
      return Buffer.from('x');
    },noop,noop);
    assert.equal(calls.join(''),net);
    const tx=await T.prepare(g,jobs,'duplicate',false,E.digest,noop,noop);
    await T.stage(tx,g,E.cached,E.digest,noop);
    await E.writeJob(g,j,()=>assert.fail('late network request'),noop,true);
    await E.verifyNew(g,jobs,noop);
    const lock=await T.install(tx,g,E.digest,noop,noop);
    try{
      for(const [name,value] of Object.entries(next))
        assert.equal(fs.readFileSync(path.join(g.root,name),'utf8'),value);
    }finally{await lock?.close();}
  });
}
test('target changed after cache-loss planning cannot complete with unverified bytes',async t=>{
  const {g,jobs,j}=fixture(t,{a:'ab'},{a:'xy'});
  const file=path.join(g.root,'a');
  fs.writeFileSync(file,'xy');
  await require('../src/reuse').alreadyWritten(g,jobs,noop);
  assert.equal(j.counts.download,0);
  fs.writeFileSync(file,'x?');
  await assert.rejects(E.writeJob(g,j,async()=>Buffer.from('!'),noop,true));
  await assert.rejects(E.verifyNew(g,jobs,noop),{code:'ARK-4001'});
});
