'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const E=require('../src/engine'), net=require('../src/connection');
const {diagnostic}=require('../src/diagnostics');
const g={build:'10',target:'11',depots:[{id:2399831,owner:2399830,old:'101'}]};
const target='5515816407087574530', jobs=[{d:{...g.depots[0],target}}];
function info(gid=target,build='11'){
  return {2399830:{appinfo:{depots:{branches:{public:{buildid:build}},2399831:{manifests:{public:{gid}}}}}}};
}
test('online metadata distinguishes unavailable data, missing plan, mismatches and changed build without rounding IDs',()=>{
  E.checkRemote(g,jobs,info());
  for(const [apps,plan,code] of [[{},jobs,'ARK-3201'],[info(null),jobs,'ARK-3201'],[info(Number(target)),jobs,'ARK-3201'],
    [info(),[],'ARK-3202'],[info('5515816407087574531'),jobs,'ARK-3203'],[info(target,'12'),jobs,'ARK-3204']]){
    assert.throws(()=>E.checkRemote(g,plan,apps),e=>diagnostic('metadata',e).code===code);
  }
});
test('offline checks are scoped to this install and target and never infer a patch from stale cache',()=>{
 const m=require('../src/manifest-check'),name='depot_2399831_101_'+target+'.delta';
 for(const [markers,apps,status] of [
    [[],info(),'missing'],[['depot_2399831_1_2.delta'],info(),'source'],[[name,name],info(),'multiple'],
    [[name],info(),'match'],[[name],info('15'),'different'],[[name],info('15','12'),'unknown'],
    [[],info('101'),'unchanged'],[[name],{},'unknown']]){
   const result=m.compareLocal(g,markers,apps[2399830]?.appinfo);
   assert.equal(result.status,status);
   assert(!JSON.stringify(result).includes('delta'));
 }
});
test('incomplete Steam metadata is re-read once but a genuine mismatch stops immediately',async()=>{
 let calls=0;
 const query=async()=>++calls===1?info(null):info();
 assert.deepEqual(await net.checkedMetadata({},g,jobs,async()=>{},query),info());
 assert.equal(calls,2);
 calls=0;
 await assert.rejects(net.checkedMetadata({},g,jobs,async()=>{},async()=>{calls++;return info('102')}),{code:'ARK-3203'});
 assert.equal(calls,1);
});
test('network diagnostics separate login, authorization, connectivity and CDN failures',()=>{
 assert.equal(diagnostic('auth',Error('No Steam servers available')).code,'ARK-3002');
 assert.equal(diagnostic('auth',Error('Malformed CM list response')).code,'ARK-3002');
 assert.equal(diagnostic('auth',Object.assign(Error('request failed'),{code:403})).code,'HTTP 403');
 assert.equal(diagnostic('download',Error('HTTP error 403')).code,'ARK-3101');
 assert.equal(diagnostic('auth',Error('private-test-data')).code,'ARK-3001');
 assert.equal(diagnostic('auth',Error('socket hang up')).code,'ECONNRESET');
});
test('directory rejects insecure, ineligible and malformed nodes and deduplicates allowed HTTPS nodes',()=>{
 const {servers}=require('../src/steam-directory');
 const node={type:'CDN',host:'example.invalid',https_support:'optional'};
 const data=[node,node,{...node,host:'other.invalid',allowed_app_ids:[42]},
  {...node,host:'http.invalid',https_support:'unavailable'},{...node,host:'127.0.0.1'}, {...node,vhost:'a/b'}];
 const rows=servers(data,2399830);assert.equal(rows.length,1);
 assert.equal(rows[0].Host,node.host);assert.equal(rows[0].https_support,'mandatory');
});
test('healthy path uses one original lookup, no extra fetch or sleep, and one metadata read',async()=>{
 const {directory}=require('../src/steam-directory');
 const original=[{Host:'first.invalid',https_support:'optional'},{Host:'second.invalid',https_support:'mandatory'}];
 let lookups=0,queries=0;
 const rows=await directory({},2399830,async()=>{lookups++;return {servers:original}},assert.fail,assert.fail);
 assert.equal(rows,original);assert.equal(lookups,1);
 await net.checkedMetadata({},g,jobs,async()=>{},async()=>{queries++;return info()});
 assert.equal(queries,1);
});
test('directory retries only transient errors and keeps proxy and app scope unchanged',async()=>{
 const {directory}=require('../src/steam-directory');let calls=0;
 const node={type:'CDN',host:'example.invalid',https_support:'mandatory',allowed_app_ids:[2399830]};
 const c={cellID:17,routeAgent:{}};
 const result=await directory(c,2399830,async()=>{calls++;throw Error('Request timed out')},async(path,agent)=>{
   calls++;assert.equal(agent,c.routeAgent);assert.match(path,/cell_id=17&max_servers=60/);return {servers:[node]}},async()=>{});
 assert.equal(result.length,1);assert.equal(calls,2);
 assert.deepEqual(await directory(c,2399830,assert.fail,assert.fail,assert.fail),result);
 await assert.rejects(directory(c,42,async()=>({servers:[]}),async()=>({servers:[node]})),{code:'ARK-3102'});
 for(const code of [401,403,429]){
   calls=0;
   await assert.rejects(directory({},2399830,async()=>{calls++;throw Error('HTTP error '+code)},assert.fail,assert.fail),e=>diagnostic('download',e).code==='HTTP '+code);
   assert.equal(calls,1);
 }
});
test('manual probe separates two directory checks, does not expose addresses or replace global route',async()=>{
 const {probe}=require('../src/steam-directory'),https=require('node:https'),agent=https.globalAgent;
 const result=await probe({mode:'direct'},async path=>{
   if(path.includes('GetCMList'))return {success:true,serverlist:[{realm:'steamglobal',type:'websockets',endpoint:'private.invalid:443'}]};
   throw Object.assign(Error('hidden.invalid'),{code:'ETIMEDOUT'});
 });
 assert.equal(result.login.count,1);assert.equal(result.content.code,'ETIMEDOUT');
 assert(!JSON.stringify(result).includes('.invalid'));assert.equal(https.globalAgent,agent);
});
