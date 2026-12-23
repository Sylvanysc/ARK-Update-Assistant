'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const E=require('../src/engine'), L=require('../src/local'), S=require('../src/stash');
const net=require('../src/connection'), {schedule}=require('../src/plan');
const GiB=2**30, MiB=2**20;
const noop=()=>{};
const d={owner:2399830,id:2399831};
const hosts=n=>Array.from({length:n},(_,i)=>({Host:'edge'+i+'.example.invalid',https_support:'mandatory'}));
test('installation folder accepts Windows names while rejecting path escape and device aliases',()=>{
  const parse=dir=>L.parse('"appid" "2399830" "installdir" "'+dir+'" "buildid" "10" "StateFlags" "4" "SizeOnDisk" "3" "InstalledDepots" {"2399831" {"manifest" "1" "size" "3"}}');
  for(const dir of ['方舟：生存飞升 (DLC) [本地]','Test..build & + #1','ÅRK! 🌊']) assert.equal(parse(dir).dir,dir);
  for(const dir of ['.','..','C:folder','a/b','..\\evil','abc.','x ','CON.txt','NUL','com1','lpt².log','a|b','bad*','a?b','a\x01'])assert.throws(()=>parse(dir),dir);
});
test('RAM policy keeps a small working set under pressure and can return to RAM before writes',async t=>{
  const mem=t.mock.method(os,'freemem',()=>10*GiB);
  const plan={files:[{filename:'a',ops:[{offset:0,len:1,type:'move',src:{file:'a',offset:1,len:1}},
    {offset:1,len:1,type:'move',src:{file:'a',offset:0,len:1}}]}]};
  assert.equal(S.estimate(plan).ramLimit,2*GiB);
  mem.mock.mockImplementation(()=>GiB);
  assert.equal(S.estimate(plan).ramLimit,20*MiB);
  assert.equal(S.estimate(plan).spill,0);
  mem.mock.mockImplementation(()=>256*MiB);
  const j={plan,...S.estimate(plan)},p={jobs:[j],totals:{...S.summary([j]),reserve:2*GiB+j.spill}};
  assert.equal(j.spill,4096);
  mem.mock.mockImplementation(()=>10*GiB);
  S.refresh(p);
  assert.equal(p.totals.spill,0);assert.equal(p.totals.reserve,2*GiB);
});
test('compressed dependency ranges handle over four million overlaps and repeated sources',()=>{
  const n=2100,src={file:'a',offset:0,len:n};
  const plan={files:[{filename:'a',ops:Array.from({length:n},(_,offset)=>({type:'download',offset,len:1}))},
    {filename:'b',ops:Array.from({length:n},(_,i)=>({type:'move',offset:i*n,len:n,src}))}]};
  const {steps,peak}=schedule(plan);
  assert.equal(steps.length,2*n);assert.equal(peak,0);
  assert(steps.slice(0,n).every(s=>s.op.file==='b'));
});
test('a single depot can schedule more than 750000 writes',()=>{
  const ops=Array.from({length:750001},(_,offset)=>({type:'download',offset,len:1}));
  const out=schedule({files:[{filename:'a',ops}]});
  assert.equal(out.steps.length,ops.length);assert.equal(out.peak,0);
});
test('multi-file cycles and duplicate sources preserve every destination byte',()=>{
  const {buildPlan}=require('../src/plan');
  let seed=719;
  const random=n=>((seed=(seed*16807)%2147483647)%n);
  const make=()=>['a','b','c'].map(filename=>{
    const rows=Array.from({length:10+random(30)},()=>String.fromCharCode(65+random(12)).repeat(1+random(4)));
    let size=0;
    const chunks=rows.map(row=>{
      const offset=size;size+=row.length;
      return {sha:L.sha(row),cb_original:row.length,cb_compressed:row.length,offset};
    });
    return {filename,bytes:Buffer.from(rows.join('')),sha_content:L.sha(rows.join('')),size,chunks};
  });
  for(let i=0;i<500;i++){
    const old=make(), next=make(), files={}, target={};
    for(const [k,f] of old.entries()){
      files[f.filename]=Buffer.alloc(Math.max(f.size,next[k].size));
      f.bytes.copy(files[f.filename]);
      target[f.filename]=next[k].bytes;
    }
    const {steps}=schedule(buildPlan({files:old},{files:next}));
    const stash=new Map();
    for (const {op,stash:hold,fromStash} of steps) {
      const src=op.src || op;
      const data=op.type==='download'?target[op.file]:files[src.file];
      const bytes=fromStash?stash.get(op.id):Buffer.from(data.subarray(src.offset,src.offset+op.len));
      assert.equal(L.sha(bytes),op.sha);
      if (hold) stash.set(op.id,bytes);
      else {bytes.copy(files[op.file],op.offset);stash.delete(op.id);}
    }
    assert.equal(stash.size,0);
    for(const f of next)assert.deepEqual(files[f.filename].subarray(0,f.size),f.bytes);
  }
});
test('disk margin follows the work size, never subtracting cache or growth',()=>{
  for (const [patch,margin] of [[0,256*MiB],[32*GiB,512*MiB],[200*GiB,2*GiB]]) {
    const counts={download:4,cache:9,patch,verify:patch,grow:7,added:0,removed:0,renamed:0};
    const t=E.summarize([{counts,spill:4096}]);
    assert.equal(t.margin,margin);assert.equal(t.reserve,margin+4096+16);
  }
});
test('runtime spill follows a sudden memory drop, recycles space and returns to RAM',t=>{
  const tmp=fs.realpathSync(os.tmpdir()),base=fs.mkdtempSync(path.join(tmp,'ark-live-'));
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(base)),tmp);
    assert(path.basename(base).startsWith('ark-live-'));
    fs.rmSync(base,{recursive:true,force:true});
  });
  const g={root:base,work:path.join(base,'temp')};
  const free=t.mock.method(os,'freemem',()=>8*GiB);
  let clock=1;
  const store=S.liveStore(g,null,0,()=>clock);
  try {
    const bytes=Buffer.from('test'),op={id:0,len:4,sha:L.sha(bytes)};
    store.put({op},bytes);
    assert.equal(store.memory,4);
    free.mock.mockImplementation(()=>256*MiB);clock+=2000;
    for(let i=1;i<=4;i++){
      const next={...op,id:i};
      store.put({op:next},bytes);
      assert.equal(store.extra,4096);
      assert.deepEqual(store.take(next),bytes);
    }
    assert.deepEqual(store.take(op),bytes);
    assert.equal(store.memory,0);
    free.mock.mockImplementation(()=>8*GiB);clock+=2000;
    store.put({op},bytes);assert.equal(store.memory,4);
    store.drop(op);assert.equal(store.memory,0);
  } finally {store.close();}
  assert.deepEqual(fs.readdirSync(g.work),[]);
});
test('fallback timeout keeps the remaining primary nodes eligible', async()=>{
  const servers=hosts(6);
  const user={
    getContentServers:async()=>({servers}),
    alternateServers:async()=>{throw Error('Request timed out');},
    downloadChunk:async(app,id,hash,s)=>{
      if(s.Host!==servers[5].Host) throw Error('HTTP 502');
      return {chunk:hash};
    }
  };
  assert.equal(await net.downloader(user,{wait:noop})(d,'ok'),'ok');
});
test('HTTPS chunks and manifests reach a healthy late node after transient failures',async t=>{
  const servers=hosts(11), calls=[];
  const raw={depot_id:d.id,gid_manifest:'2',files:[]};
  t.mock.method(require('steam-user/components/content_manifest.js'),'parse',()=>raw);
  const user={
    getContentServers:async()=>({servers}),
    alternateServers:async()=>[],
    downloadChunk:async(app,id,hash,s)=>{
      calls.push(s.Host);
      if(s.Host!==servers[9].Host) throw Error('HTTP 502');
      return {chunk:hash};
    },
    async getRawManifest(){
      const {servers:[s]}=await this.getContentServers();
      if(s.Host!==servers[9].Host)throw Error('HTTP 503');
      return {manifest:Buffer.from('test')};
    }
  };
  assert.equal(await net.downloader(user,{wait:noop})(d,'abc'),'abc');
  assert.equal(new Set(calls).size,10);
  assert.equal((await net.fetchManifest(user,{...d,target:'2'},noop)).manifest,raw);
});
test('adaptive downloads grow on healthy transfers and reduce on retries without skipping chunks',async t=>{
  const base=fs.realpathSync(os.tmpdir()),work=fs.mkdtempSync(path.join(base,'ark-parallel-'));
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(work)),base);
    assert(path.basename(work).startsWith('ark-parallel-'));
    fs.rmSync(work,{recursive:true,force:true});
  });
  t.mock.method(os,'freemem',()=>8*GiB);
  const data=new Map();
  for(let i=0;i<160;i++){const b=Buffer.from('data-'+i);data.set(L.sha(b),b);}
  const downloads=new Map([...data].map(([sha,b])=>[sha,{sha,len:b.length,compressed:b.length}]));
  const calls=new Set();
  let active=0,peak=0;
  const windows=[];
  const fetch=async(dep,sha,len,slow)=>{
    assert(!calls.has(sha));calls.add(sha);
    const i=calls.size;
    active++;peak=Math.max(peak,active);
    if (i>=80 && i<115) slow?.();
    // The larger window may still have requests in flight at call 110.
    // Check the effective dispatch window after the retry wave below.
    await new Promise(resolve=>setImmediate(resolve));
    active--;return data.get(sha);
  };
  await E.prefetch({work},[{d,downloads}],fetch,noop,noop,n=>windows.push({at:calls.size,n}),{storeChunk:L.atomic});
  assert.equal(calls.size,160);assert(peak>16 && peak<=calls.size,'peak '+peak);
  assert(windows.some(w=>w.at>=80 && w.at<150 && w.n<peak),JSON.stringify(windows));
});

