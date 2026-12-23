'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const E=require('../src/engine'), L=require('../src/local'), P=require('../src/plan');
const {codeOf}=require('../src/diagnostics');
const MiB=2**20, GiB=2**30;
const d={id:2399831,owner:2399830,old:'1',target:'2'};
const never=()=>assert.fail('unexpected network request');
const noop=()=>{};
function fixture(t,bytes='ABCDEFGH'){
  const tmp=fs.realpathSync(os.tmpdir()),base=fs.mkdtempSync(path.join(tmp,'ark-stash-'));
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(base)),tmp);
    fs.rmSync(base,{recursive:true,force:true});
  });
  const root=path.join(base,'game'),work=path.join(base,'cache');
  fs.mkdirSync(root);fs.mkdirSync(work);
  const file=path.join(root,'test.bin');
  fs.writeFileSync(file,bytes);
  return {g:{root,work},file};
}
function manifest(bytes){
  return {files:[{filename:'test.bin',size:bytes.length,sha_content:L.sha(bytes),
    chunks:[...bytes].map((v,i)=>({offset:i,cb_original:1,cb_compressed:1,sha:L.sha(v)}))}]};
}
test('manifest parser size limit is distinct from cycle buffer pressure',t=>{
  const stat=fs.statSync;
  t.mock.method(fs,'statSync',(p,...args)=>p==='oversize.manifest'?{size:128*MiB+1}:stat(p,...args));
  assert.throws(()=>P.loadManifest('oversize.manifest'),e=>codeOf(e)==='ARK-1106' && /128 MiB/.test(e.message));
});
test('low-memory write with no precreated cache directory can stage and verify',async t=>{
  const {g}=fixture(t);
  g.work=path.join(g.work,'fresh');
  t.mock.method(os,'freemem',()=>0);
  const j=cycle();
  await E.writeJob(g,j,never,noop,false);
  await E.verifyNew(g,[j],noop);
  assert.deepEqual(fs.readdirSync(g.work),[]);
});
function cycle(){return E.makeJob(d,manifest('ABCDEFGH'),manifest('BADCFEHG'))}
function shuffled(n,scale){
  let seed=311;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const source=Array.from({length:n},(_,i)=>({sha:L.sha(String(i)),cb_original:Math.floor((0.5+random()/2)*scale),cb_compressed:32}));
  const target=source.slice();
  for(let i=n-1;i>0;i--){const j=Math.floor(random()*(i+1));[target[i],target[j]]=[target[j],target[i]];}
  function set(rows,hash){
    let size=0;
    const chunks=rows.map(row=>{const c={...row,offset:size};size+=c.cb_original;return c});
    return {files:[{filename:'test.bin',sha_content:L.sha(hash),size,chunks}]};
  }
  return [set(source,'old'),set(target,'new')];
}
test('large reordering that used to exceed 128 MiB plans under both low and high free RAM',t=>{
  const [old,next]=shuffled(4096,MiB);
  const mem=t.mock.method(os,'freemem',()=>2*GiB);
  const low=E.makeJob(d,old,next);
  assert(low.peak>128*MiB);assert.equal(low.ramLimit,52*MiB);
  assert(low.ramPeak>low.ramLimit-MiB && low.ramPeak<=low.ramLimit);
  assert(low.spill>=low.peak-low.ramPeak);
  mem.mock.mockImplementation(()=>3.5*GiB);
  const medium=E.makeJob(d,old,next);
  assert(medium.ramPeak>128*MiB && medium.ramPeak<=384*MiB);
  assert(medium.spill<low.spill);
  mem.mock.mockImplementation(()=>32*GiB);
  const high=E.makeJob(d,old,next);
  assert(high.ramPeak===high.peak && high.ramPeak>medium.ramPeak);
  assert.equal(E.identityOf({jobs:[low]}),E.identityOf({jobs:[high]}));
});
test('disk slots are reused inside each job and reserved only once across sequential depots',async t=>{
  const {g,file}=fixture(t);
  t.mock.method(os,'freemem',()=>0);
  const j=cycle(),jobs=[j,cycle()],totals=E.summarize(jobs);
  assert.equal(j.spill,4096);
  assert.equal(totals.reserve,256*MiB+4096);
  for(const writing of [true,false])assert.equal((await E.space(g,{jobs,totals},false,writing)).needed,256*MiB+4096);
  await E.writeJob(g,j,never,noop,false);
  assert.equal(fs.readFileSync(file,'utf8'),'BADCFEHG');
  await E.verifyNew(g,[j],noop);
  assert.deepEqual(fs.readdirSync(g.work),[]);
});
test('memory pressure after planning expands the disk estimate before a write',async t=>{
  const {g}=fixture(t);
  const mem=t.mock.method(os,'freemem',()=>16*GiB);
  const j=cycle(),plan={jobs:[j],totals:E.summarize([j])};
  assert.equal(plan.totals.spill,0);
  mem.mock.mockImplementation(()=>0);
  assert.equal((await E.space(g,plan,false,true)).needed,256*MiB+4096);
  assert.equal(plan.totals.spill,4096);
  assert.equal(plan.totals.ramPeak,0);
  assert.equal((await E.space(g,plan,false,true)).needed,256*MiB+4096);
});
test('spill setup fails before touching the game if space cannot be reserved',async t=>{
  const {g,file}=fixture(t);
  t.mock.method(os,'freemem',()=>0);
  t.mock.method(fs,'statfsSync',()=>({bsize:4096,bavail:0}));
  await assert.rejects(E.writeJob(g,cycle(),never,noop,false),e=>codeOf(e)==='ARK-2001');
  assert.equal(fs.readFileSync(file,'utf8'),'ABCDEFGH');
  assert.deepEqual(fs.readdirSync(g.work),[]);
});
test('an interrupted disk-backed update releases its cache and can resume with a different RAM budget',async t=>{
  const {g,file}=fixture(t);
  const mem=t.mock.method(os,'freemem',()=>0);
  const job=cycle();assert(job.spill>0);
  await assert.rejects(E.writeJob(g,job,never,()=>{throw Error('interrupt')},false),/interrupt/);
  assert.deepEqual(fs.readdirSync(g.work),[]);
  mem.mock.mockImplementation(()=>16*GiB);
  const again=cycle();
  assert.equal(again.spill,0);
  await E.writeJob(g,again,async(_,sha)=>Buffer.from([...('ABCDEFGH')].find(v=>L.sha(v)===sha)),noop,true);
  assert.equal(fs.readFileSync(file,'utf8'),'BADCFEHG');
  await E.verifyNew(g,[again],noop);
});
test('corrupt temporary data is never written to the destination',async t=>{
  const {g,file}=fixture(t);
  t.mock.method(os,'freemem',()=>0);
  const real=fs.readSync;
  t.mock.method(fs,'readSync',function(fd,buf,off,len,pos){
    const n=real.call(fs,fd,buf,off,len,pos);
    if(n && fs.fstatSync(fd).size===4096)buf[off]^=1;
    return n;
  });
  await assert.rejects(E.writeJob(g,cycle(),never,noop,false),e=>codeOf(e)==='ARK-2006');
  assert([...fs.readFileSync(file)].every(c=>c>=65&&c<=72));
  assert.deepEqual(fs.readdirSync(g.work),[]);
});
