'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const L=require('../src/local'),E=require('../src/engine');
const noop=()=>{};
function sample(t,data){
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'ark090-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const g={root,work:path.join(root,'work'),durable:true};
  const game=path.join(root,'data.ucas');
  fs.writeFileSync(game,data);
  const manifest=value=>({files:[{filename:'data.ucas',size:value.length,sha_content:L.sha(value),
    chunks:[...value].map((c,offset)=>({sha:L.sha(c),offset,cb_original:1,cb_compressed:1}))}]});
  const d={id:2399831,old:'1',target:'2'};
  return {game,g,make:(a,b)=>E.makeJob(d,manifest(a),manifest(b))};
}
async function apply(g,j,target){
  await E.prefetch(g,[j],async(_,sha)=>Buffer.from([...target].find(c=>L.sha(c)===sha)),noop,noop);
  const w=await E.guardFiles(g,[j]);
  let writes=0;
  const orig=w.write;w.write=(...args)=>{writes++;return orig(...args)};
  try{
    await E.verifyOld(g,[j],noop,w);
    await E.writeJob(g,j,()=>assert.fail('unplanned download'),noop,false,w);
    await E.verifyNew(g,[j],noop);
  }finally{await w.close()}
  return writes;
}
for(const [before,actual,target,needed] of [
  ['AABC','XABC','AABD','D'],['ABCDEFG','ABC','BACDEFG','DEFG'],
  ['ABCDEF','ABXDZF','ABXDYE','YE'],['ABCD','ABCDXX','BCDA',''],
  ['ABCD','WXYZ','WXYZ',''],['ABCD','ABXD','ABCD','C']
]) test('restore '+actual+' against '+before+' into '+target,async t=>{
 const {game,g,make}=sample(t,actual),j=make(before,target);
 assert.equal(typeof E.repairSources,'function');
 const result=await E.repairSources(g,[j],noop,noop,{audit:true});
 assert.deepEqual([...j.downloads.keys()].sort(),[...needed].map(c=>L.sha(c)).sort());
 assert.equal(result.files+result.ready,1);
 assert.equal(fs.readFileSync(game,'utf8'),actual);
 await apply(g,j,target);
 assert.equal(fs.readFileSync(game,'utf8'),target);
});
test('cached adjacent new blocks use one pipe request',async t=>{
 const {g,make}=sample(t,'ABCD');
 assert.equal(await apply(g,make('ABCD','WXYZ'),'WXYZ'),1);
});
test('large blocks keep the single-block pipeline',async t=>{
 const size=512*1024, blocks=['A','B','C','D'].map(c=>Buffer.alloc(size,c));
 const {g}=sample(t,Buffer.concat(blocks.slice(0,2)));
 const manifest=parts=>({files:[{filename:'data.ucas',size:2*size,sha_content:L.sha(Buffer.concat(parts)),
   chunks:parts.map((b,i)=>({sha:L.sha(b),offset:i*size,cb_original:size,cb_compressed:size}))}]});
 const j=E.makeJob({id:2399831,old:'1',target:'2'},manifest(blocks.slice(0,2)),manifest(blocks.slice(2)));
 assert.equal(await apply(g,j,blocks.slice(2)),2);
});
test('contiguous Steam-sized cache blocks use bounded 4 MiB writes',async t=>{
 const size=1024**2, parts=Array.from({length:12},(_,i)=>Buffer.alloc(size,i+1));
 const {g}=sample(t,Buffer.alloc(size*parts.length));
 const manifest=chunks=>({files:[{filename:'data.ucas',size:size*chunks.length,sha_content:L.sha(Buffer.concat(chunks)),
   chunks:chunks.map((b,i)=>({sha:L.sha(b),offset:i*size,cb_original:size,cb_compressed:size}))}]});
 const j=E.makeJob({id:2399831,old:'1',target:'2'},manifest(parts.map(()=>Buffer.alloc(size))),manifest(parts));
 t.mock.method(os,'freemem',()=>4*1024**3);
 assert.equal(await apply(g,j,parts),3);
});
test('worker failure during asynchronous read-ahead drains handles, then resumes without fetching',async t=>{
 const size=1024**2,parts=Array.from({length:12},(_,i)=>Buffer.alloc(size,i+1));
 const {g}=sample(t,Buffer.alloc(size*parts.length));
 const manifest=chunks=>({files:[{filename:'data.ucas',size:size*chunks.length,sha_content:L.sha(Buffer.concat(chunks)),
   chunks:chunks.map((b,i)=>({sha:L.sha(b),offset:i*size,cb_original:size,cb_compressed:size}))}]});
 const j=E.makeJob({id:2399831,old:'1',target:'2'},manifest(parts.map(()=>Buffer.alloc(size))),manifest(parts));
 t.mock.method(os,'freemem',()=>4*1024**3);
 const data=new Map(parts.map(b=>[L.sha(b),b]));
 await E.prefetch(g,[j],async(_,hash)=>data.get(hash),noop,noop);
 const w=await E.guardFiles(g,[j]);
 let calls=0;
 try{
   await E.verifyOld(g,[j],noop,w);
   const write=w.write;
   w.write=async(...args)=>{
     if(++calls===2)throw Error('injected worker fault');
     await write(...args);
   };
   await assert.rejects(E.writeJob(g,j,()=>assert.fail(),noop,false,w),/injected worker fault/);
   assert.equal(calls,2);
 }finally{await w.close();}
 await E.writeJob(g,j,()=>assert.fail('unexpected fallback'),noop,true);
 await E.verifyNew(g,[j],noop);
});
test('assistant checks only newer stable releases and shares requests',async()=>{
 const M=require('../src/metrics');
 assert.equal(typeof M.releaseChecker,'function');
 let count=0;
 const check=M.releaseChecker(null,'0.9.0',async()=>{count++;return {tag_name:'v0.10.0'}});
 await Promise.all([check.refresh(),check.refresh()]);
 assert.equal(count,1);assert.equal(check.state.status,'new');assert.equal(check.state.latest,'0.10.0');
 for(const [tag,status] of [['v0.8.20','current'],['v0.9.0','current'],['v0.9.1-rc1','offline'],['garbage','offline']]){
  const item=M.releaseChecker(null,'0.9.0',async()=>({tag_name:tag}));
  await item.refresh();assert.equal(item.state.status,status);
 }
});

test('read the next whole cache run while the preceding batch is in flight',async t=>{
 const before='a'.repeat(32),target='ABCDEFGHIJKLMNOPQRSTUVWXYZ123456';
 const {g,make}=sample(t,before),j=make(before,target);
 await E.prefetch(g,[j],async(_,sha)=>Buffer.from([...target].find(c=>L.sha(c)===sha)),noop,noop);
 const w=await E.guardFiles(g,[j]);
 try{
   const orig=w.write,read=fs.readFileSync;
   let busy=false,overlap=0;
   w.write=async(...args)=>{busy=true;try{await orig(...args)}finally{busy=false}};
   t.mock.method(fs,'readFileSync',(file,...a)=>{
     if(busy && String(file).endsWith('.chunk'))overlap++;
     return read(file,...a);
   });
   await E.verifyOld(g,[j],noop,w);
   await E.writeJob(g,j,()=>assert.fail('missing cache'),noop,false,w);
   await E.verifyNew(g,[j],noop);
   assert.equal(overlap,16);
 }finally{await w.close()}
});

test('a damaged archive reuses old and target ranges across stream boundaries',async t=>{
 const M=1024**2;
 const block=(n,c)=>Buffer.alloc(n,c);
 const [a,b,c,d,e,x]=['A','B','C','D','E','X'].map(letter=>block(3*M,letter));
 const manifest=parts=>({files:[{filename:'data.ucas',size:parts.length*3*M,sha_content:L.sha(Buffer.concat(parts)),
   chunks:parts.map((v,i)=>({sha:L.sha(v),offset:i*3*M,cb_original:3*M,cb_compressed:2*M}))}]});
 // B is from the old layout and must move. D is already at its target.
 const actual=Buffer.concat([a,b,d,x]),target=[b,a,d,e];
 const {g,game}=sample(t,actual);
 const j=E.makeJob({id:2399831,old:'1',target:'2'},manifest([a,b,c,c]),manifest(target));
 const result=await E.repairSources(g,[j],noop,noop);
 assert.equal(result.reused,9*M);
 assert.deepEqual([...j.downloads.keys()],[L.sha(e)]);
 assert.deepEqual(fs.readFileSync(game),actual);
 await apply(g,j,target);
 assert.deepEqual(fs.readFileSync(game),Buffer.concat(target));
});

test('091 restart reuses position-aware repair evidence; changes, corruption and new plans invalidate it',async t=>{
 const {g,game,make}=sample(t,'XABC'),resumeDir=path.join(g.root,'profile');
 async function inspect(next='AABD'){
   const job=make('AABC',next);
   const result=await E.repairSources(g,[job],noop,noop,{audit:true,resumeDir});
   return {job,result};
 }
 const first=await inspect(),again=await inspect();
 assert.equal(again.result.skipped,4);
 assert.deepEqual(again.job.plan.files[0].ops,first.job.plan.files[0].ops);
 assert.deepEqual(again.job.counts,first.job.counts);
 assert(E.sameChunk(again.job.plan.files[0].checked,first.job.plan.files[0].checked));
 assert.deepEqual(again.job.plan.files[0].ops.map(o=>o.type),['move','keep','keep','download']);
 assert(!(await inspect('AABE')).result.skipped);
 fs.writeFileSync(game,'AXBC');
 assert(!(await inspect('AABE')).result.skipped);
 const dir=path.join(resumeDir,'resume-v1');
 fs.writeFileSync(path.join(dir,fs.readdirSync(dir).find(f=>f.endsWith('.json'))),'bad');
 assert(!(await inspect('AABE')).result.skipped);
 const {job,result}=await inspect('AABE');assert.equal(result.skipped,4);
 await apply(g,job,'AABE');
 assert.equal(fs.readFileSync(game,'utf8'),'AABE');
});
test('091 independent restart skips unchanged cache reads but replaces same-length damaged chunks',async t=>{
 const {g,make}=sample(t,'ABCD'),resumeDir=path.join(g.root,'profile');
 const run=async()=>{
   const j=make('ABCD','WXYZ'),sent=[];
   await E.prefetch(g,[j],async(_,hash)=>{
     const token=[...'WXYZ'].find(x=>L.sha(x)===hash);sent.push(token);return Buffer.from(token);
   },noop,noop,noop,{resumeDir});
   return {j,sent};
 };
 const {j}=await run(),read=fs.readFileSync;
 let checked=0;
 t.mock.method(fs,'readFileSync',(f,...args)=>{if(String(f).endsWith('.chunk'))checked++;return read(f,...args)});
 assert.equal((await run()).sent.length,0);assert.equal(checked,0);
 const op=[...j.downloads.values()][0];
 fs.writeFileSync(E.cacheFile(g,j,op),'!');
 assert.deepEqual((await run()).sent,['W']);
 assert.equal(E.cached(g,j,op).toString(),'W');
});
test('091 digest reads exact bytes across buffer boundaries and releases handles on cancellation',async t=>{
 const {game}=sample(t,Buffer.alloc(9*1024**2+31,99));
 let seen=0;assert.equal(await E.digest(game,n=>{seen+=n}),L.sha(fs.readFileSync(game)));
 assert.equal(seen,fs.statSync(game).size);
 await assert.rejects(E.digest(game,async()=>{throw Error('cancel')}),/cancel/);
 fs.renameSync(game,game+'.moved');
});

test('fault: abrupt process exit with three chunks committed, then one corrupted and one removed',async t=>{
 const {g,game,make}=sample(t,'ABCD'),resumeDir=path.join(g.root,'profile');
 async function child(){
   const path=require('node:path'),E=require('./src/engine'),L=require('./src/local');
   const root=process.env.ARK_TEST_DIR,g={root,work:path.join(root,'work'),durable:true};
   const resumeDir=path.join(root,'profile'),noop=()=>{};
   const manifest=value=>({files:[{filename:'data.ucas',size:value.length,sha_content:L.sha(value),
     chunks:[...value].map((c,offset)=>({sha:L.sha(c),offset,cb_original:1,cb_compressed:1}))}]});
   const j=E.makeJob({id:2399831,old:'1',target:'2'},manifest('ABCD'),manifest('WXYZ'));
   await E.repairSources(g,[j],noop,noop,{audit:true,resumeDir});
   let clock=Date.now(),completed=0;
   Date.now=()=>clock+=31000;
   await E.prefetch(g,[j],async(_,sha)=>sha===L.sha('Z')?new Promise(()=>{}):
     Buffer.from([...'WXY'].find(x=>L.sha(x)===sha)),
     n=>{if(n && ++completed===3)process.exit(23)},noop,noop,{parallel:1,resumeDir});
 }
 const p=require('node:child_process').spawnSync(process.execPath,['-e','('+child.toString()+')().catch(e=>{console.error(e);process.exitCode=1})'],
   {cwd:path.resolve(__dirname,'..'),env:{...process.env,ARK_TEST_DIR:g.root},encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(p.status,23,p.stderr || String(p.error));
 assert.equal(fs.readFileSync(game,'utf8'),'ABCD');
 const j=make('ABCD','WXYZ'),sent=[];
 const file=c=>E.cacheFile(g,j,j.downloads.get(L.sha(c)));
 assert(!fs.existsSync(file('Z')));
 fs.writeFileSync(file('X'),'!');
 fs.unlinkSync(file('Y'));
 const r=await E.repairSources(g,[j],noop,noop,{audit:true,resumeDir});
 assert.equal(r.skipped,4);
 await E.prefetch(g,[j],async(_,sha)=>{
   const x=[...'WXYZ'].find(c=>L.sha(c)===sha);sent.push(x);return Buffer.from(x);
 },noop,noop,noop,{resumeDir});
 assert.deepEqual(sent.sort(),['X','Y','Z']);
 await apply(g,j,'WXYZ');
 assert.equal(fs.readFileSync(game,'utf8'),'WXYZ');
});
test('fault: unusable profile path degrades to normal verification',async t=>{
 const {g,game,make}=sample(t,'ABCD'),resumeDir=path.join(g.root,'profile');
 fs.writeFileSync(resumeDir,'blocked');
 for(let i=0;i<2;i++){
   const j=make('ABCD','WXYZ');
   const r=await E.repairSources(g,[j],noop,noop,{audit:true,resumeDir});
   assert(!r.skipped);
   await E.prefetch(g,[j],async(_,sha)=>{
     assert.equal(i,0);return Buffer.from([...'WXYZ'].find(c=>L.sha(c)===sha));
   },noop,noop,noop,{resumeDir});
 }
 assert.equal(fs.readFileSync(resumeDir,'utf8'),'blocked');
 assert.equal(fs.readFileSync(game,'utf8'),'ABCD');
});
test('fault: independent download rechecks earlier depots before handing off to writer',async t=>{
 const {g,make}=sample(t,'ABCD'),a=make('ABCD','ABCE'),b=make('ABCD','ABCF');
 b.d={...b.d,id:2849450};
 const first=E.cacheFile(g,a,a.downloads.get(L.sha('E')));
 await assert.rejects(E.prefetch(g,[a,b],async d=>{
   if(d.id===2849450)fs.writeFileSync(first,'!');
   return Buffer.from(d.id===2849450?'F':'E');
 },noop,noop),/下载缓存损坏/);
});
