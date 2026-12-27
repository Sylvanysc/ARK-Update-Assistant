'use strict';
// Optional offline benchmark. Writes a single temporary 128 MiB archive.
// Compare a verified repeat with a cold preflight, never with the live library.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const E=require('../src/engine'),L=require('../src/local');
const noop=()=>{},MiB=2**20;
test('128 MiB preflight and restart',async t=>{
 const parent=fs.realpathSync(os.tmpdir()),root=fs.mkdtempSync(path.join(parent,'ark091-'));
 t.after(()=>{assert.equal(path.dirname(fs.realpathSync(root)),parent);fs.rmSync(root,{recursive:true,force:true});});
 const g={root,work:path.join(root,'work'),build:'1',target:'2'};
 const filename='test.ucas',file=path.join(root,filename),size=128*MiB;
 const old=crypto.createHash('sha1'),next=crypto.createHash('sha1'),chunks=[],target=[];
 for(let i=0;i<128;i++){
   const bytes=Buffer.alloc(MiB,i),after=i===127?Buffer.alloc(MiB,200):bytes;
   fs.appendFileSync(file,bytes);old.update(bytes);next.update(after);
   const block={offset:i*MiB,sha:L.sha(bytes),cb_original:MiB,cb_compressed:MiB};
   chunks.push(block);target.push({...block,sha:L.sha(after)});
 }
 const prev={files:[{filename,size,chunks,sha_content:old.digest('hex')}]};
 const dest={files:[{filename,size,chunks:target,sha_content:next.digest('hex')}]};
 const sample={stream090:[],read091:[],initial:[],resume:[]};
 async function original(){
   const h=crypto.createHash('sha1');
   for await(const b of fs.createReadStream(file,{highWaterMark:4*MiB}))h.update(b);
   return h.digest('hex');
 }
 for(let i=0;i<5;i++){
   for(const kind of i%2?['read091','stream090']:['stream090','read091']){
     const start=performance.now();
     const sha=kind==='stream090'?await original():await E.digest(file);
     assert.equal(sha,prev.files[0].sha_content);
     sample[kind].push(performance.now()-start);
   }
   const resumeDir=path.join(root,'profile'+i);
   for(const kind of ['initial','resume']){
     const job=E.makeJob({id:2399831,old:'1',target:'2'},prev,dest);
     const start=performance.now();
     const result=await E.repairSources(g,[job],noop,noop,{resumeDir});
     sample[kind].push(performance.now()-start);
     assert.equal(result.skipped||0,kind==='initial'?0:size);
     assert.equal(job.downloads.size,1);
   }
 }
 for(const [key,times] of Object.entries(sample)){
   const median=[...times].sort((a,b)=>a-b)[2];
   console.log(key,median.toFixed(2),'ms',times.map(x=>x.toFixed(2)).join(','));
 }
});
