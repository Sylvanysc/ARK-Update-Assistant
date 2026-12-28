'use strict';
// Offline synthetic Steam interruption. No network or live Steam files.
// Keep the reference bytes out of the simulated game directory.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const E=require('../src/engine'),D=require('../src/desktop'),T=require('../src/layout');
const L=require('../src/local'),reuse=require('../src/reuse');
const M=2**20,noop=()=>{},name='test.ucas';
function manifest(chunks){
  return {files:[{filename:name,size:chunks.length*M,sha_content:L.sha(Buffer.concat(chunks)),
    chunks:chunks.map((b,i)=>({offset:i*M,cb_original:M,cb_compressed:M,sha:L.sha(b)}))}]};
}
test('64 MiB missing file from paused Steam staging',async t=>{
  const chunks=Array.from({length:64},(_,i)=>Buffer.alloc(M,i+1));
  const target=manifest(chunks),old=manifest(chunks.slice().reverse());
  const byHash=new Map(chunks.map(b=>[L.sha(b),b]));
  async function run(label,stage,expected){
    const parent=fs.realpathSync(os.tmpdir()),apps=fs.mkdtempSync(path.join(parent,'ark092-'));
    try{
      const root=path.join(apps,'game'),work=path.join(apps,'work');
      const g={root,apps,work,partial:true,durable:true};
      const dir=path.join(apps,'downloading','2399830'),file=path.join(dir,name);
      for(const p of [root,dir,work])fs.mkdirSync(p,{recursive:true});
      fs.writeFileSync(file,stage);
      const start=performance.now(),j=D.repairJob(g,{id:2399831,old:'1',target:'2'},old,target),jobs=[j];
      const {staged=0}=await E.repairSources(g,jobs,noop,noop);
      const totals=E.summarize(jobs),space=await E.space(g,{jobs,totals},false);
      assert.equal(totals.download,expected*M);
      assert.equal(space.needed-totals.margin,(64+expected)*M);
      let wire=0;
      await E.prefetch(g,jobs,async(_,hash)=>{wire++;return byHash.get(hash)},noop,noop);
      assert.equal(wire,expected);
      assert.equal(E.cacheSize(g,jobs),expected*M);
      assert.equal(wire+staged/M,64);
      reuse.validate(g,jobs);
      const tx=await T.prepare(g,jobs,'sim',false,E.digest,noop,noop);
      let batches=0;
      j.reader={};
      const begin=performance.now();
      try{await T.stage(tx,g,E.cached,E.digest,()=>batches++);}
      finally{reuse.close(j);}
      const elapsed=performance.now()-begin;
      assert.equal(batches,16);
      const lock=await T.install(tx,g,E.digest,noop,noop);
      try{
        assert.equal(await E.digest(path.join(root,name)),target.files[0].sha_content);
        assert.equal(await E.digest(file),L.sha(stage));
      }finally{await lock.close();}
      t.diagnostic(JSON.stringify({label,networkMiB:wire,cacheMiB:totals.cache/M,
        stageMiB:staged/M,growMiB:totals.grow/M,reserveMiB:space.needed/M,
        batches,stageAndHashMs:Math.round(elapsed),totalMs:Math.round(performance.now()-start)}));
    }finally{
      assert.equal(path.dirname(fs.realpathSync(apps)),parent);
      assert(path.basename(apps).startsWith('ark092-'));
      fs.rmSync(apps,{recursive:true,force:true});
    }
  }
  const data=Buffer.concat(chunks);
  await run('complete',data,0);
  await run('partial',data.subarray(0,48*M),16);
  await run('reverse',Buffer.concat(chunks.slice().reverse()),0);
  await run('4KiB',Buffer.concat([Buffer.alloc(4096),data]),0);
  await run('64KiB',Buffer.concat([Buffer.alloc(65536),data]),0);
  data[4*M+1]^=1;
  await run('one-bad',data,1);
});
