'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {counter,summarize,validate}=require('../src/metrics');
const {snapshot}=require('../tools/downloads');
const at='2025-05-10T00:00:00.000Z';
const asset=(tag,n)=>({name:'ARK-Update-Assistant-'+tag+'-win-x64.zip',state:'uploaded',download_count:n});
const release=(tag,n)=>({tag_name:tag,published_at:at,assets:[asset(tag,n)]});
test('download total includes previews and later pages, excludes drafts, sources and non-package attachments',()=>{
 const main=release('v0.9.2',20);
 main.assets.push({state:'uploaded',name:'SHA256SUMS.txt',download_count:300},
   {...asset('v0.9.2',400),state:'starter'},{state:'uploaded',name:'source.zip',download_count:500});
 const s=snapshot([[main,{...release('v1',123),draft:true}],[release('v0.4.0-preview.1',10)]]);
 assert.equal(s.rows.length,2);
 assert.equal(summarize(s).total,30);
 assert.equal(summarize(snapshot([[release('v2',0)]])).total,0);
 assert.throws(()=>snapshot([[main],[main]]));
 assert.throws(()=>snapshot([[release('v1',-1)]]));
 assert.throws(()=>snapshot([[]]));
});
test('same-version ZIP replacement retains real downloads and counts each asset ID only once',()=>{
 const old={tag:'v1',id:10,download_count:28};
 const r=release('v1',28);
 r.assets[0].id=10;
 assert.equal(summarize(snapshot([[r]],[old])).total,28);
 r.assets[0].id=12;
 r.assets[0].download_count=3;
 assert.equal(summarize(snapshot([[r]],[old,old])).total,31);
});
test('invalid, duplicate, overflowing or legacy snapshots are rejected',()=>{
 const row={tag:'v1',zip:10,time:at};
 for(const rows of [[],[row,row],[{...row,zip:-1}],[{...row,zip:'8'}],[row,{...row,tag:'v2',zip:Number.MAX_SAFE_INTEGER}]])
   assert.throws(()=>summarize({rows,at}));
 assert.throws(()=>summarize({total:127,updated:1700000000}));
 assert.throws(()=>validate({enabled:true,queue:[]}));
});
test('read-only download count coalesces requests and keeps last cache on outage or stale data',async()=>{
 let stored=null,calls=0;
 const db={downloadData:()=>stored,saveDownloads:row=>{stored=row}};
 const live=counter(db,async()=>{calls++;return {total:298,updated:1700000001}});
 assert.deepEqual(Object.keys(live).sort(),['refresh','state']);
 await Promise.all([live.refresh(),live.refresh()]);
 assert.equal(calls,1);
 for(const read of [async()=>{throw Error('offline')},async()=>({total:10,updated:1700000000})]){
   const offline=counter(db,read);await offline.refresh();
   assert.deepEqual(offline.state,{total:298,updated:1700000001,status:'offline'});
 }
});
test('old reporting preferences and pending IDs stay isolated from the download counter',async t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ark-total-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const db=require('../src/profile').profile(root);
 const dir=path.join(root,'ARK-Update-Assistant');
 fs.mkdirSync(dir,{recursive:true});
 const old=path.join(dir,'success-counter.json'),fixture=JSON.stringify({enabled:true,queue:[{id:'old'}],cached:{total:127,updated:1700000000}});
 fs.writeFileSync(old,fixture);
 const c=counter(db,async()=>({total:42,updated:1700000000}));
 assert.equal(c.state.total,null);
 await c.refresh();
 assert.equal(counter(db).state.total,42);
 assert.equal(fs.readFileSync(old,'utf8'),fixture);
});
test('only a fixed public GitHub GET is made and no credentials are attached',async t=>{
 const https=require('node:https'),{Readable}=require('node:stream');
 const get=t.mock.method(https,'get',(url,opts,callback)=>{
   assert.equal(url,'https://raw.githubusercontent.com/Sylvanysc/ARK-Update-Assistant/stats/downloads.json');
   assert.deepEqual(Object.keys(opts).sort(),['agent','signal']);
   const res=Readable.from([JSON.stringify(snapshot([[release('v1',12)]]))]);
   res.statusCode=200;
   callback(res);
   return res;
 });
 const c=counter({network:()=>({mode:'direct'})});
 await c.refresh();
 assert.equal(get.mock.calls.length,1);
 assert.equal(c.state.total,12);
});

test('a local revision detects the next patch release',async()=>{
 const c=require('../src/metrics').releaseChecker(null,'0.9.4-local.1',async()=>({tag_name:'v0.9.5'}));
 await c.refresh();
 assert.equal(c.state.status,'new');
});
