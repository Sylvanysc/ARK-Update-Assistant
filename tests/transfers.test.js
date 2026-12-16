'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const E=require('../src/engine'), L=require('../src/local'), net=require('../src/connection');
const {normalize}=require('../src/network'), {eligible}=require('../src/online');
const MiB=2**20,GiB=2**30, noop=()=>{};
const d={owner:2399830,id:2399831,old:'12'};
test('download meter uses recent network bytes only and forgets pre-pause speed',()=>{
  let t=0;
  const rate=E.downloadMeter(()=>t);
  t=1000;assert.equal(rate(2*MiB),2*MiB);
  t=2000;assert.equal(rate(0),MiB);
  t=11000;assert.equal(rate(),0);
  t=12000;assert.equal(rate(MiB),MiB/10);
  t=13000;assert.equal(rate(0,true),0);
  t=14000;assert.equal(rate(MiB),MiB);
});
function temp(t) {
  const tmp=fs.realpathSync(os.tmpdir()),dir=fs.mkdtempSync(path.join(tmp,'ark-window-'));
  t.after(()=>{assert.equal(fs.realpathSync(dir),dir);assert.equal(path.dirname(dir),tmp);
    assert(path.basename(dir).startsWith('ark-window-'));fs.rmSync(dir,{recursive:true,force:true});});
  return dir;
}
test('options survive restart, old preferences default to automatic, malformed input is rejected',t=>{
  const dir=temp(t), profile=()=>require('../src/profile').profile(dir);
  for(const parallel of [1,4,8,12,16,17,32,64,96]){
    const cfg={mode:'direct',address:'',parallel,slowSwitch:false};
    profile().saveNetwork(cfg);assert.deepEqual(profile().network(),cfg);
  }
  for(const parallel of [-1,'4',Number.MAX_SAFE_INTEGER+1,Infinity,1.1])assert.throws(()=>normalize({mode:'system',parallel}));
  assert.throws(()=>normalize({mode:'direct',slowSwitch:'false'}));
  assert.deepEqual(normalize({mode:'system',parallel:0,slowSwitch:true}),{mode:'system',address:''});
});
async function simulate(t,config,first,rest,memory=8) {
  const work=temp(t), times=[], windows=[],data=new Map(), events=[];
  let time=0, calls=0, active=0, peak=0;
  t.mock.method(os,'freemem',()=>memory*GiB);
  t.mock.method(performance,'now',()=>time);
  for(let i=0;i<64;i++){const b=Buffer.from('part'+i);data.set(L.sha(b),b);}
  const downloads=new Map([...data].map(([sha,b])=>[sha,{sha,len:b.length,compressed:b.length}]));
  const fetch=async(dep,sha,len,retry)=>{
    active++; peak=Math.max(active,peak);
    const i=calls++;
    if(i<config.failures)retry();
    return new Promise(resolve=>events.push({at:time+(i?rest:first),run:()=>{active--;resolve(data.get(sha));}}));
  };
  let done=false,fail;
  const job={d,downloads};
  const task=E.prefetch({work},[job],fetch,noop,noop,n=>windows.push(n),{...config,now:()=>time,storeChunk:L.atomic})
    .catch(e=>{fail=e;}).finally(()=>{done=true;});
  while(!done){
    await new Promise(resolve=>setImmediate(resolve));
    events.sort((a,b)=>a.at-b.at);
    if(events.length){const e=events.shift();time=e.at;e.run();times.push(time);}
  }
  await task;if(fail)throw fail;assert.equal(calls,64);
  await E.prefetch({work},[job],()=>assert.fail(),(n,dep,file,wire)=>assert(!wire),noop);
  return {windows,peak,time};
}
test('a delayed initial wave and stable 3 second chunks do not trap downloads at one',async t=>{
  const result=await simulate(t,{},9000,3000);
  assert(Math.min(...result.windows)>=4);assert(result.peak>4);
  assert(result.time<70000);
});
test('sustained retries cut the window then stable slow responses recover',async t=>{
  const {windows}=await simulate(t,{failures:16},3000,3000);
  assert(Math.min(...windows)<4);assert(windows.at(-1)>=4);
});
test('manual mode holds eight transfers despite latency and retry signals',async t=>{
  const {peak,windows}=await simulate(t,{parallel:8,failures:6},9100,9100);
  assert.equal(peak,8);assert.deepEqual(windows,[8]);
});
test('network can proceed while a flush is pending, but prefetch waits for it',async t=>{
  const work=temp(t);
  const data=[Buffer.from('a'),Buffer.from('b')];
  const downloads=new Map(data.map(b=>[L.sha(b),{sha:L.sha(b),len:1,compressed:1}]));
  let release,completed=false,calls=0;
  const held=new Promise(resolve=>{release=resolve;});
  const rename=fs.promises.rename;
  t.mock.method(fs.promises,'rename',async(from,to)=>{
    if(to.endsWith(L.sha(data[0])+'.chunk'))await held;
    await rename(from,to);
  });
  const task=E.prefetch({work},[{d,downloads}],async()=>data[calls++],noop,noop,noop,{parallel:1})
    .then(()=>{completed=true;});
  await new Promise(resolve=>setImmediate(resolve));
  try { assert.equal(calls,2); assert(!completed); } finally { release();await task; }
  assert(completed);
  await E.prefetch({work},[{d,downloads}],()=>assert.fail(),noop,noop);
});
test('automatic and custom windows can exceed 16 on a healthy link',async t=>{
  assert((await simulate(t,{},50,50)).peak>16);
  assert.equal((await simulate(t,{parallel:37},80,80)).peak,37);
});
test('critical memory pressure still bounds manual requests',async t=>{
  assert.equal((await simulate(t,{parallel:16},10,10,1.2)).peak,1);
});
function cdn({enabled=true,primary=4000,alternative=300,invalid=false,failure,onlyOne=false}={}){
  let time=0, epoch=0;
  const data=Buffer.alloc(256*1024,8),sha=L.sha(data),calls=[],log=[];
  const servers=['a','b'].map(id=>({Host:id+'.example.invalid',https_support:'mandatory'}));
  const user={getContentServers:async()=>({servers:onlyOne?[servers[0]]:servers}),
    alternateServers:async()=>[servers[1]],
    downloadChunk:async(app,id,hash,server)=>{
      const alt=server.Host===servers[1].Host;
      calls.push(alt?'b':'a');
      time+=alt?alternative:primary;
      if(alt&&failure)throw Error(failure);
      return {chunk:alt&&invalid?Buffer.alloc(data.length):data};
    }};
  const fetch=net.downloader(user,{now:()=>time,pauseEpoch:()=>epoch,report:m=>log.push(m),slowSwitch:enabled,wait:noop});
  const run=async(n=9)=>{for(let i=0;i<n;i++)assert.equal(await fetch(d,sha,data.length,noop,data.length),data);};
  return {run,calls,log,resume:()=>{epoch++;time+=20000;}};
}
test('parallel requests distribute required chunks across HTTPS hosts, without duplicating downloads',async()=>{
  const s=cdn({primary:50,alternative:50});
  await s.run(1);
  await Promise.all(Array.from({length:12},()=>s.run(1)));
  assert.equal(s.calls.length,13);
  assert(s.calls.includes('b'));
  const single=cdn({primary:50,enabled:false});
  await Promise.all(Array.from({length:12},()=>single.run(1)));
  assert(!single.calls.includes('b'));
});
test('a failed secondary does not disable the primary; a 429 stops further scheduling',async()=>{
  for (const status of [502,429]) {
    const s=cdn({primary:50,failure:'HTTP '+status});
    await s.run(1);
    const results=await Promise.allSettled(Array.from({length:8},()=>s.run(1)));
    assert.equal(s.calls.filter(x=>x==='b').length,1);
    if (status===502) assert(results.every(r=>r.status==='fulfilled'));
    else await assert.rejects(s.run(1),/429/);
  }
});
test('a pause discards queued speed trials before any new requests',async()=>{
  const s=cdn();await s.run(5);s.resume();await s.run(2);
  assert.deepEqual(s.calls,Array(7).fill('a'));
});
test('parallel workers share a single speed trial and a cooldown',async()=>{
  const s=cdn({alternative:6500});await s.run(5);
  await Promise.all(Array.from({length:8},()=>s.run(1)));
  assert.equal(s.calls.filter(x=>x==='b').length,1);
  assert.equal(s.calls.length,13);
});
test('1558 must not widen the exception to other locked states',()=>{
  const g={branch:'public',build:'24427885',depots:[d]};
  for(const flags of [1558-512,1558+128,1558+1048576,1558+4194304])
    assert.throws(()=>eligible({...g,flags}),e=>e.code==='ARK-1109');
});
test('slow transfers compare a real HTTPS chunk and stay on a faster server without duplicate requests',async()=>{
  for(const onlyOne of [false,true]){
    const s=cdn({onlyOne});await s.run();assert.equal(s.calls.length,9);
    assert.equal(s.calls[0],'a');assert.equal(s.calls.at(-1),'b');assert(s.log.some(m=>/较快/.test(m)));
  }
});
test('healthy or disabled stays local, slower or unreachable trial retains original',async()=>{
  for(const config of [{enabled:false},{primary:50}]){
    const s=cdn(config);await s.run(24);assert(!s.calls.includes('b'));
  }
  for(const config of [{alternative:7000},{failure:'HTTP 502'}]){
    const s=cdn(config);await s.run();assert(s.calls.includes('b'));assert.equal(s.calls.at(-1),'a');
  }
});
test('a denial or invalid alternate payload never initiates a switch',async()=>{
  for(const config of [{invalid:true},{failure:'HTTP 429'}]){
    const s=cdn(config);await assert.rejects(s.run());assert(!s.log.some(m=>/较快/.test(m)));
  }
});
test('1109 distinguishes invalid metadata, paused residuals and unsafe Steam operations',()=>{
  const g={branch:'public',build:'24427885',depots:[d]};
  for(const flags of [4,6,550,4|512|1048576,4|512|524288])eligible({...g,flags});
  for(const flags of [0,1,128|4,4|16,4|1048576,4|131072,4|2097152,4|4194304,4|2048,4|512|262144]){
    assert.throws(()=>eligible({...g,flags}),e=>e.code==='ARK-1109');
  }
  assert.throws(()=>eligible({...g,flags:4,build:'0'}),/版本号/);
  assert.throws(()=>eligible({...g,flags:4,depots:[{...d,old:'0'}]}),/内容库/);
});
