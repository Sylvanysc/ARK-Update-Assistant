'use strict';
const https = require('node:https');
const {randomUUID} = require('node:crypto');
const network = require('./network');
const summaryURL='https://raw.githubusercontent.com/Sylvanysc/ARK-Update-Assistant/stats/success.json';
const endpoint='https://ark-success.sylvanysc-ark.workers.dev/v1/success';
const week=7*86400000;

function validate(row) {
  if (!row || Object.keys(row).sort().join(',')!=='total,updated' ||
    !Number.isSafeInteger(row.total) || row.total<0 || !Number.isSafeInteger(row.updated) ||
    row.updated<1700000000 || row.updated>Date.now()/1000+300) throw Error('Invalid summary');
  return {total:row.total,updated:row.updated};
}
async function request(profile,event) {
  const session=network.activate(network.resolveRoute(profile.network()),undefined,false);
  const body=event ? JSON.stringify({id:event.id}) : null;
  try {
    return await new Promise((resolve,reject)=>{
      const req=https.request(body?endpoint:summaryURL,{
        agent:session.agent,method:body?'POST':'GET',
        headers:body?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}:{},
        signal:AbortSignal.timeout(body?15000:10000),
      },res=>{
        res.on('error',reject);
        if(res.statusCode!==(body?204:200)){res.resume();reject(Error('Counter unavailable'));return;}
        let data='';
        res.setEncoding('utf8');
        res.on('data',chunk=>{data+=chunk;if(data.length>512)res.destroy(Error('Invalid summary'));});
        res.on('end',()=>{
          try {resolve(body?undefined:validate(JSON.parse(data)));} catch(e){reject(e);}
        });
      });
      req.on('error',reject);
      req.end(body);
    });
  } finally {session.close();}
}
function counter(profile,send=event=>request(profile,event),read=()=>request(profile)) {
  function load() {
    try {
      const row=profile.counterData();
      const enabled=row.enabled===true;
      const queue=enabled ? row.queue.filter(x=>
        typeof x.id==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x.id)
        && Number.isSafeInteger(x.created) && x.created<=Date.now() && Date.now()-x.created<week
      ).slice(-128).map(({id,created})=>({id,created})) : [];
      const cached=row.cached ? validate(row.cached) : null;
      return {enabled,queue,cached};
    } catch {return {enabled:false,queue:[],cached:null};}
  }
  let active,reading;
  const initial=load();
  const state={pending:initial.queue.length,enabled:initial.enabled,total:initial.cached?.total??null,status:'cached'};
  async function processEvents() {
    const batch=load().queue;
    for(const {id} of batch) {
      const data=load();
      if(!data.enabled || !data.queue.some(x=>x.id===id)) continue;
      await send({id});
      const current=load();
      current.queue=current.queue.filter(x=>x.id!==id);
      profile.saveCounter(current);
      state.pending=current.queue.length;
    }
  }
  return {
    state,enabled:()=>load().enabled,
    enable(value) {
      const row=load();
      row.enabled=!!value;
      if(!row.enabled)row.queue=[];
      profile.saveCounter(row);
      state.enabled=row.enabled;
      state.pending=row.queue.length;
    },
    committed() {
      const row=load();
      if(!row.enabled)return;
      row.queue.push({id:randomUUID(),created:Date.now()});
      row.queue=row.queue.slice(-128);
      profile.saveCounter(row);
      state.pending=row.queue.length;
    },
    flush() {
      if(!active) active=processEvents().then(()=>true,()=>false).finally(()=>{active=null;});
      return active;
    },
    refresh() {
      if(!reading) {
        state.status='loading';
        reading=Promise.resolve().then(read).then(value=>{
          const row=load(), next=validate(value);
          if(next.total < (row.cached?.total??0))throw Error('Stale count');
          state.total=next.total;
          state.status='online';
          row.cached=next;
          try{profile.saveCounter(row);}catch{}
        }).catch(()=>{state.status='offline';}).finally(()=>{reading=null;});
      }
      return reading;
    }
  };
}
module.exports={counter,validate};
