'use strict';
const https=require('node:https'),{isIP}=require('node:net');
const {setTimeout:pause}=require('node:timers/promises');
const {codeOf}=require('./diagnostics');
const {APP}=require('./local');
const network=require('./network');
const loginPath='/ISteamDirectory/GetCMListForConnect/v0001/?cellid=0&format=json';
const contentPath=(cell,limit)=>'/IContentServerDirectoryService/GetServersForSteamPipe/v0001/?cell_id='+cell+'&max_servers='+limit+'&format=json';
const malformed=()=>Object.assign(Error('Invalid Steam directory response'),{code:'ARK-3103'});
// Public Steam directory only. Do not follow redirects or forward Steam credentials.
function read(path,agent,timeout=12000){
 return new Promise((resolve,reject)=>{
  const req=https.get({hostname:'api.steampowered.com',path,agent,headers:{Accept:'application/json','User-Agent':'Valve/Steam HTTP Client 1.0'}},res=>{
   res.on('error',reject);
   if(res.statusCode!==200){res.resume();reject(Object.assign(Error('Steam directory HTTP error'),{statusCode:res.statusCode,directory:true}));return}
   let data='';
   res.setEncoding('utf8');
   res.on('data',part=>{data+=part;if(data.length>2097152)res.destroy(malformed())});
   res.on('end',()=>{
     try{const r=JSON.parse(data).response;if(!r)throw malformed();resolve(r)}
     catch{reject(malformed())}
   });
  });
  const timer=setTimeout(()=>req.destroy(Object.assign(Error('Directory timeout'),{code:'ETIMEDOUT'})),timeout);
  req.on('close',()=>clearTimeout(timer));
  req.on('error',reject);
 });
}
function host(s){
 return typeof s==='string'&&s.length<=253&&!isIP(s)&&s.includes('.')&&
  !s.toLowerCase().endsWith('.localhost')&&/^[a-z]{2,63}$/i.test(s.split('.').at(-1))&&
  s.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}
function primaryRows(client){
 const value=client._contentServerCache?.response?.response?.servers;
 if(Array.isArray(value))return value;
 if(value && typeof value==='object' && Object.keys(value).every(k=>/^\d+$/.test(k)))return Object.values(value);
}
const key=s=>(s.Host+'|'+(s.vhost||s.Host)).toLowerCase();
function select(list,app,exclude=new Set()){
 if(!Array.isArray(list))throw malformed();
 const stats={total:list.length,type:0,transport:0,host:0,scope:0,duplicate:0,excluded:0,accepted:0,http:0};
 const seen=new Set(),rows=[],http=[];
 for(const s of list){
  if(!['CDN','SteamCache'].includes(s?.type)||[true,1,'1'].includes(s.use_as_proxy)){stats.type++;continue}
  const name=s.host??s.Host;
  if(!host(name)||(s.vhost&&!host(s.vhost))){stats.host++;continue}
  if(s.allowed_app_ids!=null&&(!Array.isArray(s.allowed_app_ids)||!s.allowed_app_ids.some(i=>String(i)===String(app)))){stats.scope++;continue}
  const secure=['mandatory','optional'].includes(s.https_support);
  const row={Host:name,vhost:s.vhost||name,https_support:secure?'mandatory':'unavailable',
    usetokenauth:[1,'1',true].includes(s.usetokenauth)?1:0};
  if(!secure && !(s.https_support==='unavailable' && ![true,1,'1'].includes(s.steam_china_only) &&
    [undefined,null,false,0,'0'].includes(s.usetokenauth) &&
    [name,row.vhost].every(v=>v.toLowerCase().endsWith('.steamcontent.com')))){
    stats.transport++;continue;
  }
  const id=key(row);
  if(exclude.has(id)){stats.excluded++;continue}
  if(seen.has(secure+id)){stats.duplicate++;continue}
  seen.add(secure+id);
  if(secure)rows.push(row);
  else {stats.transport++;http.push(row)}
 }
 stats.accepted=rows.length;
 stats.http=http.length;
 return {stats,rows,http};
}
const servers=(list,app)=>select(list,app).rows;
// A fallback belongs to one authorized session, cell and owning app. Keep
// transport candidates in memory only. Never include server names in reports.
const caches=new WeakMap();
function state(client,app){
 const cell=Number.isSafeInteger(client.cellID)&&client.cellID>=0?client.cellID:0;
 if(!caches.has(client))caches.set(client,new Map());
 const map=caches.get(client);
 let entry=map.get(app);
 if(!entry||entry.cell!==cell||entry.until<=Date.now()){
   entry={cell,until:Date.now()+3600000,http:new Map(),reported:new Set()};
   map.set(app,entry);
 }
 return entry;
}
function inspect(client,app,list,cell,source,excluded){
 const result=select(list,app,excluded),entry=state(client,app);
 const report={app,cell,source,...result.stats};
 const signature=JSON.stringify(report);
 if(!entry.reported.has(signature)){
   entry.reported.add(signature);
   client.directoryReport?.(report);
 }
 for(const row of result.http)entry.http.set(key(row),row);
 return result.rows;
}
function httpCandidates(client,app){
 return client.httpChunks===true?[...state(client,app).http.values()]:[];
}
function transient(error){
 return /^(TIMEOUT|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|ENETUNREACH|HTTP (408|5\d\d))$/.test(codeOf(error))||
   /^(No content servers available|No servers found)$/.test(error.message);
}
function gate(client){if(client.cancelled?.())throw Error('已取消任务，保留已下载的数据块。')}
// steam-user 5.3 ships the protobuf schemas but has no high-level method for
// this directory on the logged-in Steam connection. No new login or Web token.
async function sessionDirectory(client,cell){
 const schema=require('steam-user/protobufs/generated/_load.js');
 const method='ContentServerDirectory.GetServersForSteamPipe#1';
 const msg=require('steam-user/enums/EMsg.js').ServiceMethodCallFromClient;
 const request=schema.CContentServerDirectory_GetServersForSteamPipe_Request;
 const response=schema.CContentServerDirectory_GetServersForSteamPipe_Response;
 const data=request.encode({cell_id:cell,max_servers:60}).finish();
 let timer;
 try {
   return await new Promise((resolve,reject)=>{
     timer=setTimeout(()=>reject(Error('Directory timeout')),5000);
     client._send({msg,proto:{target_job_name:method}},data,(body,header)=>{
       try{
         if(header?.proto?.target_job_name!==method)throw malformed();
         const result=header.proto.eresult;
         if(result!=null && result!==1)throw Object.assign(Error('Steam directory unavailable'),{eresult:result});
         const buf=Buffer.isBuffer(body)?body:body.toBuffer();
         if(buf.length>2097152)throw malformed();
         const decoded=response.toObject(response.decode(buf));
         resolve(decoded.servers||[]);
       }catch(e){reject(e)}
     });
   });
 }finally{clearTimeout(timer)}
}
// Query only the official HTTPS directory. 0 = automatic. 32 and 1 are
// distinct SteamPipe cells. No IP override, login region or system changes.
async function regional(client,app,fetch=read,excluded=new Set()){
 const entry=state(client,app);
 const cells=[...new Set([entry.cell,0,32,1])];
 let last,received=false;
 for(const cell of cells){
   gate(client);
   try{
     const {servers:list}=await fetch(contentPath(cell,60),client.routeAgent,6000);
     gate(client);
     const rows=inspect(client,app,list,cell,cell===entry.cell?'expanded':'region',excluded);
     received=true;
     if(rows.length){
       entry.rows=rows;
       return rows;
     }
   }catch(e){
     client.directoryReport?.({app,cell,source:'region',code:codeOf(e)});
     if(!transient(e))throw e;
     last=e;
   }
 }
 // When the public API is unavailable use the existing authenticated channel.
 // A permanent error above (including 401, 403, 429 and TLS) never comes here.
 if(last && client.steamID && typeof client._send==='function'){
   gate(client);
   const cell=entry.cell===32?1:32;
   try {
     const list=await sessionDirectory(client,cell);
     gate(client);
     const rows=inspect(client,app,list,cell,'session',excluded);
     received=true;
     if(rows.length){entry.rows=rows;return rows}
   } catch(e) {
     client.directoryReport?.({app,cell,source:'session',code:codeOf(e)});
     if(!transient(e))throw e;
   }
 }
 if(last&&!received)throw last;
 throw Object.assign(Error('未找到支持 HTTPS 的 Steam 内容服务器。请换用可信网络，或使用 Steam 更新。'),{code:'ARK-3102'});
}
async function directory(client,app,primary,fetch=read,wait=pause){
 const entry=state(client,app);
 gate(client);
 if(entry.rows)return entry.rows;
 try{
   const result=await primary();
   if(!Array.isArray(result?.servers))throw malformed();
   const raw=primaryRows(client);
   const rows=inspect(client,app,Array.isArray(raw)?raw:result.servers.map(s=>({type:'CDN',...s})),entry.cell,'primary');
   // Keep the original server ordering and steam-user cache on the healthy path.
   if(rows.length){
     const allowed=new Set(rows.map(key));
     const original=result.servers.filter(s=>s&&['mandatory','optional'].includes(s.https_support)&&allowed.has(key(s)));
     if(original.length)return original.length===result.servers.length?result.servers:original;
     return rows;
   }
 }catch(e){
   const code=codeOf(e);
   if(code==='UNKNOWN'&&e.message==='Malformed response')throw malformed();
   if(code==='HTTP 403')throw Object.assign(Error('Steam directory HTTP error'),{statusCode:403,directory:true});
   if(!transient(e))throw e;
   const raw=primaryRows(client);
   if(Array.isArray(raw)&&e.message==='No content servers available')inspect(client,app,raw,entry.cell,'primary');
   else client.directoryReport?.({app,cell:entry.cell,source:'primary',code});
   await wait(800);
 }
 return regional(client,app,fetch);
}
async function alternate(client,app,used,fetch=read){
 const exclude=new Set(used.map(key));
 try{return await regional(client,app,fetch,exclude)}
 catch(e){if(e.code==='ARK-3102')return [];throw e}
}
async function probe(config,fetch=read){
 const session=network.activate(network.resolveRoute(config),undefined,false);
 async function check(login){
  const start=Date.now(),attempts=[];
  try{
    let count;
    if(login){
      const r=await fetch(loginPath,session.agent);
      if(!(r.success===true||r.success===1)||!Array.isArray(r.serverlist))return {code:'ARK-3002'};
      count=r.serverlist.filter(x=>x?.realm==='steamglobal'&&x.type==='websockets'&&typeof x.endpoint==='string'&&x.endpoint.endsWith(':443')).length;
    }else{
      const client={routeAgent:session.agent,directoryReport:r=>attempts.push(r)};
      count=(await regional(client,APP,fetch)).length;
    }
    return {code:count?'OK':login?'ARK-3002':'ARK-3102',ms:Date.now()-start,count,attempts};
  }catch(e){return {code:login&&e.code==='ARK-3103'?'ARK-3002':codeOf(e),ms:Date.now()-start,attempts,...(e.code==='ARK-3102'?{count:0}:{})}}
 }
 try{const [login,content]=await Promise.all([check(true),check(false)]);return {login,content}}
 finally{session.close()}
}
module.exports={probe,servers,directory,select,alternate,httpCandidates};
