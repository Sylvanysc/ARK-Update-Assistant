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
