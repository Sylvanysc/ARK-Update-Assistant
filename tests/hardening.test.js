'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const L = require('../src/local'), E = require('../src/engine');
const { verifyManifests } = require('../src/connection');
const { normalize, fingerprint, schedule, buildPlan } = require('../src/plan');
const schema = require('steam-user/protobufs/generated/_load.js');
const Content = require('steam-user/components/content_manifest.js');
const d = {owner:2399830, id:2399831, old:'100', target:'101', marker:'depot_2399831_100_101.delta'};
const noop = () => {};
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-harden-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  const g = { root, apps:root, work:path.join(root, 'work') };
  fs.mkdirSync(path.join(root,'downloading'));
  return g;
}
function manifest(text, filename = 'a.bin') {
  const chunks = Array.from(text, (x,offset) => ({sha:L.sha(x),offset,cb_original:1,cb_compressed:2}));
  return {depot_id:d.id, gid_manifest:'101', files:[{filename, size:text.length, flags:0, sha_content:L.sha(text), chunks}]};
}
function binary(text) {
  const f = manifest(text).files[0];
  f.sha_content = Buffer.from(f.sha_content, 'hex');
  for (const c of f.chunks) c.sha = Buffer.from(c.sha, 'hex');
  function section(magic, proto, obj) {
    const data = proto.encode(obj).finish(), head = Buffer.alloc(8);
    head.writeUInt32LE(magic);
    head.writeUInt32LE(data.length,4);
    return Buffer.concat([head,data]);
  }
  return Buffer.concat([
    section(0x71f617d0,schema.ContentManifestPayload,{mappings:[f]}),
    section(0x1f4812be,schema.ContentManifestMetadata,{depot_id:d.id,gid_manifest:d.target,filenames_encrypted:false}),
    Buffer.from('ab15c432','hex'),
  ]);
}
test('Steam protobuf HTTPS comparison rejects a substituted manifest with unchanged IDs',async()=>{
  const jobs = [{d, targetHash:fingerprint(normalize(Content.parse(binary('abc'))))}];
  let data = binary('abc'), calls = 0;
  const client = {
    getContentServers:async()=>({servers:[{Host:'example.invalid',https_support:'optional'}]}),
    async getRawManifest(owner,id,version,branch) {
      assert.deepEqual([owner,id,version,branch],[d.owner,d.id,d.target,'public']);
      const {servers:[s]} = await this.getContentServers();
      assert.equal(s.https_support,'mandatory');
      if (!calls++) throw Error('HTTP error 403');
      if (calls===2) assert.equal(s.usetokenauth,1);
      return {manifest:data};
    },
  };
  await verifyManifests(client,jobs);
  assert.equal(calls,2);
  data = binary('abe');
  await assert.rejects(verifyManifests(client,jobs), {code:'ARK-3205'});
  let denials=0;
  client.getRawManifest=async()=>{denials++;throw Error('HTTP error 403')};
  await assert.rejects(verifyManifests(client,jobs), {code:'ARK-3104'});
  assert.equal(denials,2);
  client.getContentServers = async()=>({servers:[{Host:'example.invalid',https_support:'none'}]});
  await assert.rejects(verifyManifests(client,jobs), /HTTPS/);
  const a=manifest('abc'), b=manifest('abc');
  b.files[0].chunks[1].offset=9;
  assert.notEqual(fingerprint(a),fingerprint(b));
  assert.notEqual(fingerprint(a),fingerprint(manifest('abc','A.bin')));
});
test('scheduled live cycle storage has an enforced byte limit',()=>{
  const plan = buildPlan(manifest('ab'),manifest('ba'));
  assert.equal(schedule(plan,1).peak,1);
  assert.throws(()=>schedule(plan,0), /预算/);
});
test('classify structural changes and reject junctions or hardlinks',t=>{
  const g=fixture(t), a=manifest('abc'), empty={files:[]};
  for (const [old,next,kind] of [[a,empty,'removed'],[empty,a,'added'],
    [a,manifest('abc','b.bin'),'renamed'],[a,manifest('abc','A.bin'),'renamed']])
    assert.equal(E.makeJob(d,old,next).counts[kind],1);
  const p=path.join(g.root,'a.bin');
  fs.writeFileSync(p,'abc');
  fs.linkSync(p,path.join(g.root,'other'));
  assert.throws(()=>E.validateSource(g,[E.makeJob(d,a,manifest('bac'))],false),/链接/);
  const j=path.join(g.root,'redirect');
  fs.symlinkSync(path.join(g.root,'downloading'),j,'junction');
  assert.throws(()=>L.plain(j,true), /重定向/);
  assert.throws(()=>L.installPath(j,true), {code:'INSTALL_REDIRECT',message:/设置 → 存储空间/});
  assert.throws(()=>L.installPath(p), e=>e.code !== 'INSTALL_REDIRECT' && /链接/.test(e.message));
  fs.writeFileSync(path.join(j,'test.bin'),'abc');
  const job = E.makeJob(d,manifest('abc','redirect\\test.bin'),manifest('bcd','redirect\\test.bin'));
  assert.throws(()=>E.validateSource(g,[job],false),{code:'INSTALL_REDIRECT'});
  assert.throws(()=>E.localPlan({...g,root:j,pending:true,branch:'public',build:'1',target:'2'}),
    {code:'INSTALL_REDIRECT'});
});
test('Windows write guard rejects competing writers before, during and after verification',async t=>{
  const g=fixture(t), name='测试 文件.bin', p=path.join(g.root,name);
  fs.writeFileSync(p,'ab');
  const jobs=[E.makeJob(d,manifest('ab',name),manifest('ba',name))];
  const fd=fs.openSync(p,'r+');
  try { await assert.rejects(E.guardFiles(g,jobs), /独占/); } finally { fs.closeSync(fd); }
  const lock=await E.guardFiles(g,jobs);
  try {
    await E.verifyOld(g,jobs);
    assert.throws(()=>fs.appendFileSync(p,'x'),/EBUSY|EPERM|EACCES/);
    await E.writeJob(g,jobs[0],()=>assert.fail(),noop,false,lock);
    await E.verifyNew(g,jobs,noop);
    assert.throws(()=>fs.renameSync(p,p+'.bad'),/EBUSY|EPERM|EACCES/);
    lock.check();
  } finally {await lock.close();}
  assert.equal(fs.readFileSync(p,'utf8'),'ba');
  fs.appendFileSync(p,'x');
});
test('interrupted commit leaves originals, accepts identical backups and rejects changed markers',t=>{
  const g=fixture(t), jobs=[{d,downloads:new Map()}], p=path.join(g.apps,'downloading',d.marker);
  fs.writeFileSync(p,'delta');
  E.preserveMarkers(g,jobs);
  E.preserveMarkers(g,jobs);
  assert.equal(fs.readFileSync(p,'utf8'),'delta');
  fs.writeFileSync(p,'other');
  assert.throws(()=>E.preserveMarkers(g,jobs), /备份/);
  E.cleanup(g,jobs);
  assert.equal(fs.readFileSync(p,'utf8'),'other');
  fs.writeFileSync(p,'delta');
  E.cleanup(g,jobs);
  assert(!fs.existsSync(p));
});
test('resume repairs a damaged keep region using a verified block',async t=>{
  const g=fixture(t), p=path.join(g.root,'a.bin');
  const job=E.makeJob(d,manifest('abc'),manifest('acb'));
  fs.writeFileSync(p,'xbc');
  const fetch=async (_,hash)=>Buffer.from(['a','b','c'].find(x=>L.sha(x)===hash));
  await E.writeJob(g,job,fetch,noop,true);
  await E.verifyNew(g,[job],noop);
});
test('an inherited DEBUG setting cannot print a simulated authorization response',()=>{
  const code="require('./src/main');require('debug')('steam-session:LoginSession')('poll response','test-only-fixture')";
  const r=spawnSync(process.execPath,['-e',code],{env:{...process.env,DEBUG:'*'},encoding:'utf8'});
  assert.equal(r.status,0);
  assert.doesNotMatch(r.stdout+r.stderr,/test-only-fixture/);
  const refuse="require('./src/connection').signIn({},null,{}).catch(e=>{process.exitCode=e.message.includes('Node')?0:1;console.log('blocked')})";
  const trace=spawnSync(process.execPath,['-e',refuse],{env:{...process.env,NODE_DEBUG:'https'},encoding:'utf8'});
  assert.equal(trace.status,0);
  assert.match(trace.stdout,/blocked/);
});

test('locked verified shifts bypass the payload pipe, including forward and backward dependency chains',async t=>{
  const g=fixture(t),p=path.join(g.root,'a.bin');
  for(const [before,after] of [['abcdef','aabcde'],['abcdef','bcdeff']]){
    fs.writeFileSync(p,before);
    const job=E.makeJob(d,manifest(before),manifest(after));
    const guard=await E.guardFiles(g,[job]);
    try{
      let piped=0;
      const write=guard.write;
      guard.write=(...args)=>{piped++;return write(...args);};
      await E.verifyOld(g,[job],noop,guard);
      await E.writeJob(g,job,()=>assert.fail(),noop,false,guard);
      await E.verifyNew(g,[job],noop);
      assert.equal(fs.readFileSync(p,'utf8'),after);
      assert.equal(piped,0);
    }finally{await guard.close();}
  }
});
test('recovery cannot use the normal verified shift path',async t=>{
  const g=fixture(t),p=path.join(g.root,'a.bin');
  fs.writeFileSync(p,'abcdef');
  const job=E.makeJob(d,manifest('abcdef'),manifest('aabcde'));
  const guard=await E.guardFiles(g,[job]);
  try{
    await E.verifyOld(g,[job],noop,guard);
    guard.copyBatch=()=>assert.fail('recovery must check each block');
    await E.writeJob(g,job,()=>assert.fail(),noop,true,guard);
    await E.verifyNew(g,[job],noop);
  }finally{await guard.close();}
});

test('locked moves use bounded batches and keep the dependency order for both shift directions',async t=>{
  const g=fixture(t),p=path.join(g.root,'a.bin');
  const text='abcdefghijklmnopqrstuvwxyz0123456789';
  for(const after of [text[0]+text.slice(0,-1),text.slice(1)+text.at(-1)]){
    fs.writeFileSync(p,text);
    const job=E.makeJob(d,manifest(text),manifest(after));
    const guard=await E.guardFiles(g,[job]),batches=[];
    try{
      const send=guard.copyBatch;
      guard.copyBatch=(name,ops)=>{batches.push(ops.length);return send(name,ops);};
      await E.verifyOld(g,[job],noop,guard);
      await E.writeJob(g,job,()=>assert.fail(),noop,false,guard);
      await E.verifyNew(g,[job],noop);
      assert.deepEqual(batches,[16,16,3]);
    }finally{await guard.close();}
  }
});
test('verified moves can use a larger flush window without changing the final sync',async t=>{
  t.mock.method(os,'freemem',()=>4*2**30);
  const g=fixture(t),p=path.join(g.root,'a.bin'),len=1024**2,n=97;
  const bytes=Buffer.alloc(n*len);
  for(let i=0;i<n;i++)bytes.fill(i,i*len,(i+1)*len);
  fs.writeFileSync(p,bytes);
  const make=b=>({files:[{filename:'a.bin',size:b.length,sha_content:L.sha(b),
    chunks:Array.from({length:n},(_,i)=>({offset:i*len,cb_original:len,cb_compressed:len,sha:L.sha(b.subarray(i*len,(i+1)*len))}))}]});
  const job=E.makeJob(d,make(bytes),make(Buffer.concat([bytes.subarray(0,len),bytes.subarray(0,-len)])));
  let syncs=0,total=0;
  const guard={check:noop,copyBatch:(_,ops)=>assert(ops.reduce((n,o)=>n+o.len,0)<=16*len),sync:()=>syncs++};
  await E.verifyOld(g,[job],noop,guard);
  await E.writeJob(g,job,()=>assert.fail(),n=>total+=n,false,guard);
  assert.equal(total,96*len);assert.equal(syncs,1);
});

test('cycle protection overlaps preparation but precedes destructive writes and drains on failure',async t=>{
  const g=fixture(t),p=path.join(g.root,'a.bin');
  g.durable=true;
  const before='abcdefghijklmnop',after='badcfehgjilknmpo';
  const save=E.storeChunk;
  let active=0,peak=0,fail=true,count=0;
  t.mock.method(E,'storeChunk',async(file,data)=>{
    assert(file.endsWith('.block'));
    const third=++count===3;
    peak=Math.max(peak,++active);
    try{
      if(fail&&third) throw Error('simulated journal failure');
      await new Promise(r=>setTimeout(r,20));
      await save(file,data);
    }finally{active--;}
  });
  async function run(){
    const j=E.makeJob(d,manifest(before),manifest(after)),guard=await E.guardFiles(g,[j]);
    try{
      await E.verifyOld(g,[j],noop,guard);
      await E.writeJob(g,j,()=>assert.fail(),noop,false,guard);
      await E.verifyNew(g,[j],noop);
    }finally{await guard.close();}
  }
  fs.writeFileSync(p,before);
  await assert.rejects(run(),/simulated journal failure/);
  assert.equal(active,0);assert.equal(fs.readFileSync(p,'utf8'),before);
  fail=false;peak=0;await run();
  assert.equal(active,0);assert(peak>1&&peak<=4);
  assert.equal(fs.readFileSync(p,'utf8'),after);
  assert.deepEqual(fs.readdirSync(path.join(g.work,String(d.id),'recovery')),[]);
});

test('real Windows writer preserves mixed-size moves, overlap, shared sources and resized files',async t=>{
  const g=fixture(t),old=[],next=[],expected=new Map();
  g.durable=true;
  const make=(filename,parts)=>{
    let size=0;
    const chunks=parts.map(b=>{
      const offset=size;size+=b.length;
      return {offset,cb_original:b.length,cb_compressed:b.length,sha:L.sha(b)};
    });
    return {filename,size,sha_content:L.sha(Buffer.concat(parts)),chunks};
  };
  for(let i=0;i<12;i++){
    const name='mixed-'+i+'.bin';
    const parts=Array.from({length:22},(_,k)=>Buffer.alloc(37+((i+7)*(k+23)*521)%19427,i*22+k));
    const dest=Array.from({length:19+i%7},(_,k)=>parts[(k*13+i)%22]);
    dest[7]=dest[2];
    fs.writeFileSync(path.join(g.root,name),Buffer.concat(parts));
    old.push(make(name,parts));next.push(make(name,dest));expected.set(name,Buffer.concat(dest));
  }
  const job=E.makeJob(d,{files:old},{files:next});
  assert.equal(job.downloads.size,0);
  const guard=await E.guardFiles(g,[job]);
  try{
    await E.verifyOld(g,[job],noop,guard);
    await E.writeJob(g,job,()=>assert.fail(),noop,false,guard);
    await E.verifyNew(g,[job],noop);
    for(const [name,bytes] of expected)assert.deepEqual(fs.readFileSync(path.join(g.root,name)),bytes);
  }finally{await guard.close();}
});

test('flush window counts recovery copies separately and keeps bounded time, memory and recovery limits',()=>{
  const due=require('../src/engine').flushDue,MiB=2**20;
  assert.equal(due(256*MiB,0,1600,true,4*MiB*1024),false);
  assert.equal(due(900*MiB,63*MiB,4999,true,4*MiB*1024),false);
  assert.equal(due(1024*MiB,0,20,true),true);
  assert.equal(due(256*MiB,64*MiB,100,true),true);
  assert.equal(due(64*MiB,0,5000,true),true);
  assert.equal(due(64*MiB,0,1,false),true);
  assert.equal(due(63*MiB,0,1,false),false);
  assert.equal(due(256*MiB,0,10,true,512*MiB),true);
  assert.equal(due(64*MiB,0,10,true,1024*MiB),true);
  assert.equal(due(64*MiB,0,10,true,2048*MiB),false);
  assert.equal(due(63*MiB,0,10,true,384*MiB),false);
});

test('verified writes read one upcoming download while the worker writes, skipping no hashes',async t=>{
  const g=fixture(t),p=path.join(g.root,'a.bin');
  // Nonadjacent writes must keep the one-block lookahead across separate requests.
  fs.writeFileSync(p,'abcdef');
  const job=E.makeJob(d,manifest('abcdef'),manifest('XbYdZf'));
  const cache=path.join(g.work,String(d.id));L.folder(cache);
  for(const x of 'XYZ')fs.writeFileSync(path.join(cache,L.sha(x)+'.chunk'),x);
  const guard=await E.guardFiles(g,[job]);
  try{
    let busy=false,reads=0;
    const write=guard.write,read=fs.readFileSync;
    guard.write=async(...a)=>{busy=true;try{await write(...a);}finally{busy=false;}};
    t.mock.method(fs,'readFileSync',(file,...a)=>{
      if(busy && String(file).endsWith('.chunk'))reads++;
      return read(file,...a);
    });
    await E.verifyOld(g,[job],noop,guard);
    await E.writeJob(g,job,()=>assert.fail(),noop,false,guard);
    await E.verifyNew(g,[job],noop);
    assert.equal(reads,2);
  }finally{await guard.close();}
});

test('file identity preserves native Windows file IDs and timestamps at full precision',t=>{
  const g=fixture(t),file=path.join(g.root,'precise.bin');
  fs.writeFileSync(file,'abc');
  const expected=fs.lstatSync(file,{bigint:true}),st=L.plainExact(file);
  assert.equal(st.ino,expected.ino);assert.equal(st.mtimeNs,expected.mtimeNs);
  assert.equal(L.plain(file).size,3);
  fs.linkSync(file,path.join(g.root,'link.bin'));
  assert.throws(()=>L.plainExact(file));
});

test('failed final flush keeps cycle copies and restart checks destinations before retirement',async t=>{
  const g=fixture(t),file=path.join(g.root,'a.bin');
  g.durable=true;
  fs.writeFileSync(file,'abcdefgh');
  const job=()=>E.makeJob(d,manifest('abcdefgh'),manifest('badcfehg'));
  const first=job(),guard=await E.guardFiles(g,[first]);
  try{
    await E.verifyOld(g,[first],noop,guard);
    guard.sync=async()=>{throw Error('flush failed');};
    await assert.rejects(E.writeJob(g,first,()=>assert.fail(),noop,false,guard),/flush failed/);
  }finally{await guard.close();}
  const remaining=()=>fs.readdirSync(path.join(g.work,String(d.id),'recovery')).filter(f=>f.endsWith('.block'));
  assert(remaining().length>0);
  const replay=job();
  await E.writeJob(g,replay,()=>assert.fail('unexpected network'),noop,true);
  await E.verifyNew(g,[replay],noop);
  assert.equal(remaining().length,0);
});
