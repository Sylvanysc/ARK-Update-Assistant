'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const {guardPaths}=require('../src/guard');
function files(t,count=1){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ark-writer-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return Array.from({length:count},(_,i)=>{
  const f=path.join(dir,'测试 文件 '+i+'.bin');fs.writeFileSync(f,'abc');return f;
 });
}
test('229 paths: no PowerShell dependency, lock all before mutation, binary sync and close',async t=>{
 const paths=files(t,229),old=process.env.SystemRoot;
 require('../tools/writer').compile();
 let writer;
 try{
  process.env.SystemRoot=path.dirname(paths[0]);
  writer=await guardPaths(paths);
  assert.throws(()=>fs.openSync(paths[228],'r+'));
  await writer.write(paths[228],0,Buffer.from('XYZ'));await writer.sync();
 }finally{process.env.SystemRoot=old;await writer?.close();}
 assert.equal(fs.readFileSync(paths[228],'utf8'),'XYZ');
});
test('startup hang: reap the hung helper before a single replacement starts',async t=>{
 const paths=files(t),host=require('../src/writer'),real=host.launch;
 let stuck;
 t.mock.method(host,'launch',real).mock.mockImplementationOnce(()=>{
  stuck=cp.spawn(process.execPath,['-e','setTimeout(()=>{},30000)'],{windowsHide:true});return stuck;
 });
 const w=await guardPaths(paths,null,{startupMs:1800});
 try{
  assert(stuck.exitCode!==null || stuck.signalCode);
  await w.write(paths[0],1,Buffer.from('!'));await w.sync();
 }finally{await w.close();}
 assert.equal(fs.readFileSync(paths[0],'utf8'),'a!c');
});
test('same-size replacement between lock attempts cannot be used as the original',async t=>{
 const [file]=files(t),fd=fs.openSync(file,'r+');let held=true;
 try{
  await assert.rejects(guardPaths([file],null,{retryMs:2500,onRetry(){
   if(!held)return;
   held=false;fs.closeSync(fd);fs.renameSync(file,file+'.old');fs.writeFileSync(file,'BAD');
  }}),{code:'ARK-4006'});
  assert.equal(fs.readFileSync(file,'utf8'),'BAD');
 }finally{if(held)fs.closeSync(fd);}
});
test('a lost write acknowledgement stops the session and never replays the request',async t=>{
 const paths=files(t),host=require('../src/writer'),real=host.launch;
 let child;
 t.mock.method(host,'launch',()=>child=real());
 const w=await guardPaths(paths);
 try{
  const exit=require('node:events').once(child,'close');
  child.kill();await exit;
  await assert.rejects(async()=>w.write(paths[0],0,Buffer.from('xyz')),{code:'ARK-4005'});
  assert.equal(fs.readFileSync(paths[0],'utf8'),'abc');
 }finally{await w.close();}
});

test('persistent silent startup is bounded and leaves the original accessible',async t=>{
 const [p]=files(t),host=require('../src/writer'),children=[];
 t.mock.method(host,'launch',()=>{
  const child=cp.spawn(process.execPath,['-e','setTimeout(()=>{},30000)'],{windowsHide:true});
  children.push(child);return child;
 });
 await assert.rejects(guardPaths([p],null,{startupMs:120}),{code:'ARK-4004'});
 assert.equal(children.length,2);
 assert(children.every(c=>c.exitCode!==null || c.signalCode));
 assert.equal(fs.readFileSync(p,'utf8'),'abc');
 fs.appendFileSync(p,'x');
});
test('persistent sharing violation releases an earlier handle, including on retry exhaustion',async t=>{
 const paths=files(t,3),fd=fs.openSync(paths[2],'r+');
 try{
  await assert.rejects(guardPaths(paths,null,{retryMs:500}),{code:'ARK-4002',writeFile:path.basename(paths[2])});
  fs.appendFileSync(paths[0],'x');
 }finally{fs.closeSync(fd);}
});
test('standalone writer check uses only a disposable directory and verifies bytes',async t=>{
 const {checkWriter}=require('../src/writer-check');
 const root=path.dirname(files(t)[0]);
 const before=fs.readdirSync(root);
 await checkWriter(root);
 assert.deepEqual(fs.readdirSync(root),before);
});
