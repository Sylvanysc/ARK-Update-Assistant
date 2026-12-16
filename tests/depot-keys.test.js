'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const crypto = require('node:crypto'), zlib = require('node:zlib');
const https = require('node:https'), { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');
const { Hashing } = require('@doctormckay/stdlib');
const { UpdateClient, logout, downloader, friendly } = require('../src/connection');
const { diagnostic } = require('../src/diagnostics');
const app=2399830, depot=2399831;
const ok = (id,key) => ({eresult:1,depot_id:id,depot_encryption_key:key});
function fixture(t,send) {
  const client=new UpdateClient({dataDirectory:null, autoRelogin:false});
  assert(!client.storage);
  client.logOff=()=>{};
  client._send=(_,body,cb)=>send(body,cb);
  client.getContentServers=async()=>({servers:['a','b'].map(x=>({Host:x+'.example.invalid',https_support:'mandatory'}))});
  t.after(()=>logout({client}));
  return client;
}
function encode(data,key) {
  const iv=crypto.randomBytes(16), header=Buffer.alloc(8), footer=Buffer.alloc(15);
  header.write('VSZa');
  const crc=Hashing.crc32(data);
  header.writeUInt32LE(crc,4); footer.writeUInt32LE(crc);footer.writeUInt32LE(data.length,4);footer.write('zsv',12);
  const ecb=crypto.createCipheriv('aes-256-ecb',key,null), cbc=crypto.createCipheriv('aes-256-cbc',key,iv);
  ecb.setAutoPadding(false);
  return Buffer.concat([ecb.update(iv),ecb.final(),cbc.update(Buffer.concat([header,zlib.zstdCompressSync(data),footer])),cbc.final()]);
}
test('4000 real steam-user chunk decodes, 15 workers, one depot request',async t=>{
  const key=crypto.randomBytes(32), data=Buffer.alloc(process.env.ARK_TEST_MIB==='1'?1048576:4096,9);
  const sha=crypto.hash('sha1',data), wire=encode(data,key);
  let sent=0, requests=0, completed=0;
  const client=fixture(t,(body,cb)=>{
    sent++;
    assert.equal(body.depot_id,depot);
    queueMicrotask(()=>cb(ok(depot,Buffer.from(key))));
  });
  t.mock.method(https,'request',(opts,respond)=>{
    assert.match(opts.hostname,/^[ab]\.example\.invalid$/);
    requests++;
    const req=new EventEmitter();
    req.end=()=>queueMicrotask(()=>respond(Object.assign(Readable.from([wire]),{
      headers:{'content-length':String(wire.length)},statusCode:200,
    })));
    return req;
  });
  const get=downloader(client);
  await Promise.all(Array.from({length:15},async(_,worker)=>{
    for(let i=worker;i<4000;i+=15){
      const part=await get({id:depot,owner:app},sha,data.length,()=>{},wire.length);
      assert(part.equals(data));
      completed++;
    }
  }));
  t.diagnostic(JSON.stringify({bytesPerChunk:data.length,completed,requests,depotRequests:sent}));
  assert.equal(completed,4000);
  assert.equal(requests,4000);
  assert.equal(sent,1);
});
test('cold readers coalesce and keys are scoped to owner, depot and current client',async t=>{
  let sent=0;
  const send=({depot_id},cb)=>{sent++;setImmediate(()=>cb(ok(depot_id,crypto.randomBytes(32))));};
  const a=fixture(t,send), b=fixture(t,send);
  const results=await Promise.all(Array.from({length:64},()=>a.getDepotDecryptionKey(app,depot)));
  assert.equal(sent,1);
  assert(results.every(r=>r.key.equals(results[0].key)));
  const next=await a.getDepotDecryptionKey(String(app),String(depot));
  assert(next.key.equals(results[0].key));
  await Promise.all([a.getDepotDecryptionKey(app+1,depot),a.getDepotDecryptionKey(app,depot+1),b.getDepotDecryptionKey(app,depot)]);
  assert.equal(sent,4);
  logout({client:a});
  await assert.rejects(a.getDepotDecryptionKey(app,depot));
  await b.getDepotDecryptionKey(app,depot);
  assert.equal(sent,4);
});
test('late replies cannot restore a disconnected session',async t=>{
  let finish;
  const c=fixture(t,(_,cb)=>{finish=cb;});
  const pending=c.getDepotDecryptionKey(app,depot);
  await new Promise(resolve=>setImmediate(resolve));
  c.emit('disconnected');
  finish(ok(depot,crypto.randomBytes(32)));
  await assert.rejects(pending);
  await assert.rejects(c.getDepotDecryptionKey(app,depot));
});
test('failed requests are evicted, explicit denials are not automatically retried',async t=>{
  let sent=0;
  const c=fixture(t,(_,cb)=>cb(++sent===1?{eresult:15}:ok(depot,crypto.randomBytes(32))));
  const results=await Promise.allSettled(Array.from({length:20},()=>c.getDepotDecryptionKey(app,depot)));
  assert(results.every(r=>r.status==='rejected'));
  assert.equal(sent,1);
  await c.getDepotDecryptionKey(app,depot);
  assert.equal(sent,2);
});
test('one shared timeout retry, no CDN rotation for a Steam key-service failure',async t=>{
  let sent=0, switches=0;
  const c=fixture(t,()=>{sent++;throw Error('Request timed out');});
  const get=downloader(c,{wait:async()=>{},report:()=>{switches++;}});
  const results=await Promise.allSettled(Array.from({length:15},()=>get({owner:app,id:depot},'abc',10)));
  assert(results.every(r=>r.status==='rejected'));
  assert.equal(diagnostic('download',results[0].reason).code,'ARK-3105');
  assert.match(friendly(results[0].reason,'download'),/密钥/);
  assert.equal(sent,2);
  assert.equal(switches,0);
});
test('a transient failure retries once across concurrent calls including callback consumers',async t=>{
  let sent=0;
  const original=crypto.randomBytes(32);
  const c=fixture(t,(_,cb)=>{
    if(++sent===1)throw Error('Request timed out');
    cb(ok(depot,original));
  });
  const call=new Promise((resolve,reject)=>c.getDepotDecryptionKey(app,depot,(err,key)=>err?reject(err):resolve(key)));
  const readers=Array.from({length:15},()=>c.getDepotDecryptionKey(app,depot));
  const first=await call;
  assert(first.equals(original));
  first.fill(0);
  for(const r of await Promise.all(readers))assert(r.key.equals(original));
  assert((await c.getDepotDecryptionKey(app,depot)).key.equals(original));
  assert.equal(sent,2);
});
test('malformed keys are rejected and do not poison the next attempt',async t=>{
  let sent=0;
  const c=fixture(t,(_,cb)=>cb(ok(depot,Buffer.alloc(++sent===1?8:32))));
  await assert.rejects(c.getDepotDecryptionKey(app,depot));
  await c.getDepotDecryptionKey(app,depot);
  assert.equal(sent,2);
});
