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
function read(path,agent){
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
  const timer=setTimeout(()=>req.destroy(Object.assign(Error('Directory timeout'),{code:'ETIMEDOUT'})),12000);
  req.on('close',()=>clearTimeout(timer));
  req.on('error',reject);
 });
}
function host(s){
 return typeof s==='string'&&s.length<=253&&!isIP(s)&&s.includes('.')&&
  !s.toLowerCase().endsWith('.localhost')&&/^[a-z]{2,63}$/i.test(s.split('.').at(-1))&&
  s.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}
function servers(list,app){
 if(!Array.isArray(list))throw malformed();
 const seen=new Set(),out=[];
 for(const s of list){
  if(!['CDN','SteamCache'].includes(s?.type)||!['mandatory','optional'].includes(s.https_support))continue;
  if(!host(s.host)||(s.vhost&&!host(s.vhost)))continue;
  if(s.allowed_app_ids!=null&&(!Array.isArray(s.allowed_app_ids)||!s.allowed_app_ids.some(i=>String(i)===String(app))))continue;
  const key=(s.host+'|'+(s.vhost||s.host)).toLowerCase();
  if(seen.has(key))continue;
  seen.add(key);
  out.push({Host:s.host,vhost:s.vhost||s.host,https_support:'mandatory',
    usetokenauth:[1,'1',true].includes(s.usetokenauth)?1:0});
 }
 return out;
}
// Keep steam-user's original request, order and one-hour cache on the healthy path.
// Only a transient failure or an empty HTTPS selection warrants a second lookup.
const expanded=new WeakMap();
async function directory(client,app,primary,fetch=read,wait=pause){
 const cell=Number.isSafeInteger(client.cellID)&&client.cellID>=0?client.cellID:0;
 const cached=expanded.get(client);
 if(cached?.cell===cell&&cached.until>Date.now()){
   const rows=servers(cached.list,app);
   if(rows.length)return rows;
 }
 try{
   const result=await primary();
   if(!Array.isArray(result?.servers))throw malformed();
   if(result.servers.some(s=>s&&['mandatory','optional'].includes(s.https_support)&&
     /^[a-z0-9.-]+$/i.test(s.Host||'')&&(!s.vhost||/^[a-z0-9.-]+$/i.test(s.vhost))))return result.servers;
 }catch(e){
   const code=codeOf(e);
   if(code==='UNKNOWN'&&e.message==='Malformed response')throw malformed();
   if(code==='HTTP 403')throw Object.assign(Error('Steam directory HTTP error'),{statusCode:403,directory:true});
   if(!/^(TIMEOUT|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|ENETUNREACH|HTTP (408|5\d\d))$/.test(code)&&
     !(code==='UNKNOWN'&&/^(No content servers available|No servers found)$/.test(e.message)))throw e;
   await wait(800);
 }
 const list=(await fetch(contentPath(cell,60),client.routeAgent)).servers;
 const rows=servers(list,app);
 if(!rows.length)throw Object.assign(Error('未找到支持 HTTPS 的 Steam 内容服务器。请换用可信网络，或使用 Steam 更新。'),{code:'ARK-3102'});
 expanded.set(client,{cell,list,until:Date.now()+3600000});
 return rows;
}
async function probe(config,fetch=read){
 const session=network.activate(network.resolveRoute(config),undefined,false);
 async function check(login){
  const start=Date.now();
  try{
    const r=await fetch(login?loginPath:contentPath(0,60),session.agent);
    if(login&&(!(r.success===true||r.success===1)||!Array.isArray(r.serverlist)))return {code:'ARK-3002'};
    const count=login?r.serverlist.filter(x=>x?.realm==='steamglobal'&&x.type==='websockets'&&typeof x.endpoint==='string'&&x.endpoint.endsWith(':443')).length:servers(r.servers,APP).length;
    return {code:count?'OK':login?'ARK-3002':'ARK-3102',ms:Date.now()-start,count};
  }catch(e){return {code:login&&e.code==='ARK-3103'?'ARK-3002':codeOf(e),ms:Date.now()-start}}
 }
 try{const [login,content]=await Promise.all([check(true),check(false)]);return {login,content}}
 finally{session.close()}
}
module.exports={probe,servers,directory};
