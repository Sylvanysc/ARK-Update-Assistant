'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const D=require('../src/steam-directory'), net=require('../src/connection');
const {normalize}=require('../src/network');
const app=2399830, depot={id:2399831,owner:app};
const node={type:'SteamCache',host:'cache.example.invalid',https_support:'mandatory'};
const plain={type:'CDN',host:'cache.steamcontent.com',https_support:'unavailable'};
const wait=async()=>{};
test('Steam session directory restores service when the Web API times out, never after denial',async()=>{
 const schema=require('steam-user/protobufs/generated/_load.js');
 const req=schema.CContentServerDirectory_GetServersForSteamPipe_Request;
 const res=schema.CContentServerDirectory_GetServersForSteamPipe_Response;
 const method='ContentServerDirectory.GetServersForSteamPipe#1';
 let calls=0;
 const client={cellID:7,steamID:{},_send(h,b,cb){
   calls++;
   assert.equal(h.proto.target_job_name,method);
   const request=req.decode(b);assert.equal(request.max_servers,60);
   cb(res.encode({servers:[node,{...node,host:'other.invalid',allowed_app_ids:[42]}]}).finish(),
      {proto:{target_job_name:method,eresult:1}});
 }};
 const primary=async()=>({servers:[]});
 const rows=await D.directory(client,app,primary,async()=>{throw Error('Request timed out')},wait);
 assert.equal(calls,1);assert.deepEqual(rows.map(s=>s.Host),[node.host]);
 await assert.rejects(D.directory(client,42,primary,async()=>{throw Error('HTTP 403')},wait));
 assert.equal(calls,1);
});
test('VDF entries retain the upstream raw count when steam-user returns only accepted nodes',async()=>{
 const rows=[];
 const c={directoryReport:r=>rows.push(r),_contentServerCache:{response:{response:{servers:{0:{...node,use_as_proxy:'0'},1:plain}}}}};
 await D.directory(c,app,async()=>({servers:[{Host:node.host,https_support:'mandatory'}]}),assert.fail,assert.fail);
 assert.equal(rows[0].total,2);assert.equal(rows[0].accepted,1);
});
test('manual probe reports one reason per rejected row, tries another official cell and omits host names',async()=>{
 const seen=[];
 const result=await D.probe({mode:'direct'},async path=>{
   if(path.includes('GetCMList'))return {success:true,serverlist:[]};
   const cell=Number(new URL(path,'https://api.steampowered.com').searchParams.get('cell_id'));
   seen.push(cell);
   return {servers:cell?[node,node]:[plain,{...node,type:'Proxy'},{...node,host:'127.0.0.1'},{...node,allowed_app_ids:[7]}]};
 });
 assert.equal(result.content.code,'OK');assert.equal(result.content.count,1);
 assert.equal(seen[0],0);assert.equal(seen.length,2);assert(seen[1]>0);
 const [a,b]=result.content.attempts;
 assert.deepEqual([a.total,a.type,a.transport,a.host,a.scope,a.accepted,a.http],[4,1,1,1,1,0,1]);
 assert.equal(b.duplicate,1);assert.equal(b.accepted,1);
 assert(!JSON.stringify(result).includes('example.invalid'));
});
test('primary raw counts include nodes filtered upstream; empty regional pool expands and caches by application',async()=>{
 const log=[],raw=[plain,{...node,allowed_app_ids:[42]}];
 const client={cellID:17,routeAgent:{},directoryReport:r=>log.push(r),_contentServerCache:{response:{response:{servers:raw}}}};
 const seen=[];
 const fetch=async(path,agent)=>{
   assert.equal(agent,client.routeAgent);
   const cell=Number(path.match(/cell_id=(\d+)/)[1]); seen.push(cell);
   return {servers:cell!==0&&cell!==17?[node]:raw};
 };
 const primary=async()=>({servers:[{Host:plain.host,https_support:'unavailable'}]});
 const rows=await D.directory(client,app,primary,fetch,wait);
 assert.equal(rows[0].Host,node.host);assert.deepEqual(seen.slice(0,2),[17,0]);assert.equal(seen.length,3);
 assert.equal(log[0].total,2);assert.equal(log[0].scope,1);assert.equal(log.at(-1).accepted,1);
 assert.deepEqual(await D.directory(client,app,assert.fail,assert.fail,assert.fail),rows);
 assert(!JSON.stringify(log).includes('steamcontent.com'));
});
test('fallback is bounded, honors cancellation and never retries a denied or TLS-invalid directory',async()=>{
 for(const error of [Object.assign(Error('forbidden'),{statusCode:403}),Object.assign(Error(),{code:'CERT_HAS_EXPIRED'}),Object.assign(Error(),{statusCode:429})]){
   let n=0;
   await assert.rejects(D.directory({},app,async()=>({servers:[]}),async()=>{n++;throw error},wait));
   assert.equal(n,1);
 }
 let count=0;
 await assert.rejects(D.directory({},app,async()=>({servers:[]}),async()=>{count++;return {servers:[]}},wait),{code:'ARK-3102'});
 assert(count>=2&&count<=4);
 const client={cellID:9,cancelled:()=>true};
 await assert.rejects(D.directory(client,app,async()=>({servers:[]}),assert.fail,wait),/已取消/);
});
test('only explicitly enabled direct mode admits tokenless Valve HTTP candidates',()=>{
 assert.equal(normalize({mode:'direct',httpChunks:true}).httpChunks,true);
 for(const mode of ['system','manual'])assert(!normalize({mode,address:'http://localhost:7777',httpChunks:true}).httpChunks);
 const list=[plain,{...plain,usetokenauth:1},{...plain,host:'private.invalid'},{...plain,allowed_app_ids:[42]},
 {...plain,host:'invalidsteamcontent.com'},{...plain,use_as_proxy:true},{...plain,vhost:'wrong.invalid'}];
 assert.equal(D.servers(list,app).length,0);
 assert.deepEqual(D.select(list,app).http.map(r=>r.Host),[plain.host]);
});
test('direct HTTP is used only for encrypted chunks after HTTPS exhaustion and never retries with credentials',async t=>{
 const http=require('node:http'),crypto=require('node:crypto'),zlib=require('node:zlib'),{Readable}=require('node:stream');
 const data=Buffer.from('verified only after decryption'),hash=crypto.hash('sha1',data);
 const key=crypto.randomBytes(32),iv=crypto.randomBytes(16);
 const ecb=crypto.createCipheriv('aes-256-ecb',key,null),cbc=crypto.createCipheriv('aes-256-cbc',key,iv);
 ecb.setAutoPadding(false);
 const head=Buffer.from('VSZa0000'),tail=Buffer.alloc(15);
 tail.writeUInt32LE(data.length,4);tail.write('zsv',12);
 const frame=Buffer.concat([head,zlib.zstdCompressSync(data),tail]);
 const encrypted=Buffer.concat([ecb.update(iv),ecb.final(),cbc.update(frame),cbc.final()]);
 let requests=0,status=200,fail='Request timed out';
 t.mock.method(http,'get',(opts,callback)=>{
   requests++;assert.equal(opts.hostname,plain.host);assert.equal(opts.path,'/depot/2399831/chunk/'+hash);
   assert.deepEqual(Object.keys(opts.headers),['Host','Accept-Encoding','User-Agent']);
   const stream=Readable.from([encrypted]);stream.statusCode=status;stream.headers={};
   process.nextTick(()=>callback(stream));
   return Object.assign(new (require('node:events').EventEmitter)(),{destroy(){}});
 });
 const user={getContentServers:async()=>({servers:[{Host:node.host,https_support:'mandatory'}]}),
   alternateServers:async()=>[],downloadChunk:async()=>{throw Error(fail)},
   getDepotDecryptionKey:async()=>({key})};
 await D.directory(user,app,async()=>({servers:[{...plain,Host:plain.host},{...node,Host:node.host}]}),assert.fail,wait);
 const run=()=>net.downloader(user,{wait})(depot,hash,data.length);
 await assert.rejects(run());assert.equal(requests,0);
 user.httpChunks=true;
 for(fail of ['HTTP 403','HTTP 429','certificate error','Checksum mismatch']){
   await assert.rejects(run());assert.equal(requests,0);
 }
 fail='Request timed out';
 assert.deepEqual(await run(),data);assert.equal(requests,1);
 status=403;await assert.rejects(run());assert.equal(requests,2);
 status=200;
 const messages=[];
 user.getContentServers=async()=>({servers:[]});
 const only=net.downloader(user,{wait,report:m=>messages.push(m)});
 assert.deepEqual(await only(depot,hash,data.length),data);
 assert(messages.some(s=>s.includes('HTTP ')));
 await assert.rejects(only(depot,hash));
 assert.equal(requests,3);
 encrypted[0]^=1;await assert.rejects(run());assert.equal(requests,4);
});
test('a dead HTTPS chunk pool requests a fresh region; a responsive pool never does',async()=>{
 const calls=[];
 const user={getContentServers:async()=>({servers:[{Host:node.host,https_support:'mandatory'}]}),
  alternateServers:async()=>[{Host:'alt.example.invalid',https_support:'mandatory'}],
  downloadChunk:async(a,id,hash,s)=>{calls.push(s.Host);if(s.Host===node.host)throw Error('Request timed out');return {chunk:hash}}};
 const fetch=net.downloader(user,{wait});
 assert.equal(await fetch(depot,'abc'),'abc');assert.equal(await fetch(depot,'xyz'),'xyz');
 assert.deepEqual(calls,[node.host,'alt.example.invalid','alt.example.invalid']);
});
test('manifest discovery changes regions on transient transport failure without weakening HTTPS',async()=>{
 let n=0;
 const client={getContentServers:async()=>({servers:[{Host:node.host,https_support:'mandatory'}]}),
   alternateServers:async()=>[{Host:'alt.example.invalid',https_support:'optional'}],
   async getRawManifest(){
    const {servers:[row]}=await this.getContentServers();
    assert.equal(row.https_support,'mandatory');n++;
    if(row.Host===node.host)throw Error('Request timed out');
    return {manifest:Buffer.from('deliberately invalid')};
   }};
 await assert.rejects(net.fetchManifest(client,{...depot,target:'4'},wait),{code:'ARK-3205'});
 assert.equal(n,2);
});
