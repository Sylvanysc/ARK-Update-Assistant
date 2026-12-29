'use strict';
// Read only the public download snapshot and stable release metadata. No event queue, client ID or GitHub credentials.
const https=require('node:https');
const network=require('./network');
const url='https://raw.githubusercontent.com/Sylvanysc/ARK-Update-Assistant/stats/downloads.json';
function validate(row) {
  if (!row || Object.keys(row).sort().join(',')!=='total,updated' ||
      !Number.isSafeInteger(row.total) || row.total<0 || !Number.isSafeInteger(row.updated) ||
      row.updated<1700000000 || row.updated>Date.now()/1000+300) throw Error('Invalid download count');
  return {total:row.total,updated:row.updated};
}
function summarize(data) {
  const tags=new Set();
  if(!Array.isArray(data?.rows)||!data.rows.length || typeof data.at!=='string') throw Error('Empty release list');
  let total=0;
  for(const r of data.rows){
    if(typeof r?.tag!=='string'||!/^v[0-9][0-9a-zA-Z._-]*$/.test(r.tag)||tags.has(r.tag)||
       !Number.isSafeInteger(r.zip)||r.zip<0||!Number.isFinite(Date.parse(r.time)))throw Error('Invalid release');
    total+=r.zip;
    tags.add(r.tag);
  }
  return validate({total,updated:Math.floor(Date.parse(data.at)/1000)});
}
async function request(profile,release=false) {
  const session=network.activate(network.resolveRoute(profile.network()),undefined,false);
  try{
    return await new Promise((resolve,reject)=>{
      https.get(release?'https://api.github.com/repos/Sylvanysc/ARK-Update-Assistant/releases/latest':url,
        {agent:session.agent,...(release?{headers:{'User-Agent':'ARK-Update-Assistant'}}:{}),signal:AbortSignal.timeout(10000)},res=>{
        res.on('error',reject);
        if(res.statusCode!==200){res.resume();reject(Error('Downloads unavailable'));return;}
        let data='';
        res.setEncoding('utf8');
        res.on('data',part=>{data+=part;if(data.length>262144)res.destroy(Error('Snapshot too large'));});
        res.on('end',()=>{
          try{const row=JSON.parse(data);resolve(release?row:summarize(row))}catch(e){reject(e)}
        });
      }).on('error',reject);
    });
  }finally{session.close()}
}
function counter(profile,read=()=>request(profile)){
  let cached,reading;
  try{cached=validate(profile.downloadData())}catch{}
  const state={total:cached?.total??null,status:'cached',updated:cached?.updated??null};
  return {state,refresh(){
    if(!reading){
      state.status='loading';
      reading=Promise.resolve().then(read).then(value=>{
        const next=validate(value);
        if(next.updated<state.updated)throw Error('Stale snapshot');
        state.status='online';
        if(next.total===state.total&&next.updated===state.updated)return;
        Object.assign(state,next);
        try{profile.saveDownloads(next)}catch{}
      }).catch(()=>{state.status='offline'}).finally(()=>{reading=null});
    }
    return reading;
  }};
}
function releaseChecker(profile,version,read=()=>request(profile,true)){
  let pending;
  const state={status:'idle'};
  return {state,refresh(){
    if(pending)return pending;
    state.status='checking';
    pending=Promise.resolve().then(read).then(row=>{
      const tag=row?.tag_name;
      if(row?.draft || row?.prerelease || typeof tag!=='string' ||
        !/^v(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(tag))
        throw Error('Invalid release');
      const parts=version.split('-')[0].split('.').map(Number);
      const delta=tag.slice(1).split('.').map((x,i)=>Number(x)-parts[i]).find(n=>n!==0);
      state.latest=tag.slice(1);
      state.status=delta>0?'new':'current';
    }).catch(()=>{state.status='offline'}).finally(()=>{pending=null});
    return pending;
  }};
}
module.exports={counter,summarize,validate,releaseChecker};
