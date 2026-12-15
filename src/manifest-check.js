'use strict';
const {APP}=require('./local');
const BASE=2399831;
function decimal(value){
  if(typeof value==='number'&&!Number.isSafeInteger(value))return null;
  if(!['number','bigint','string'].includes(typeof value))return null;
  return /^[1-9]\d{0,19}$/.test(String(value))&&BigInt(value)<=0xffffffffffffffffn ? String(value):null;
}
function gid(value){return decimal(value?.gid??value)}
function compareLocal(g,markers,info){
  const old=g.depots.find(d=>d.id===BASE)?.old;
  const all=markers.map(n=>/^depot_2399831_(\d{1,20})_(\d{1,20})\.delta$/.exec(n)).filter(Boolean);
  const matches=all.filter(m=>m[1]===old);
  const cached=decimal(info?.depots?.branches?.public?.buildid)===g.target ?
    gid(info?.depots?.[BASE]?.manifests?.public):null;
  const planned=matches.length===1?decimal(matches[0][2]):null;
  const status=matches.length>1?'multiple':!matches.length&&cached===old?'unchanged':
    !matches.length&&all.length?'source':!cached?'unknown':!matches.length?'missing':
    cached===planned?'match':'different';
  return {status,from:decimal(g.build),to:decimal(g.target),installed:decimal(old),planned,cached,markers:matches.length};
}
function checkRemote(g,jobs,apps){
 return inspect(g,apps,jobs);
}
function publicPlan(g,apps){
 return inspect(g,apps,null);
}
function inspect(g,apps,jobs){
 const base=apps?.[g.appId||APP]?.appinfo?.depots;
 const build=decimal(base?.branches?.public?.buildid);
 function fail(code,msg,d,planned,online){
   const e=Object.assign(new Error(msg),{code});
   e.comparison={depot:decimal(d?.id),installed:decimal(d?.old),planned:decimal(planned),online:decimal(online),build};
   throw e;
 }
 if(!build) fail('ARK-3201','Steam 未返回完整的公开分支信息。请稍后重试，仍失败请使用 Steam 更新。');
 if(jobs && build!==g.target)fail('ARK-3204','Steam 的目标版本已改变。请在下载页重新准备更新。');
 const targets=new Map((jobs||[]).map(j=>[j.d.id,j.d.target]));
 const changed=[];
 for(const d of g.depots){
   const fromOwner=apps?.[d.owner]?.appinfo?.depots?.[d.id]?.manifests?.public;
   const online=gid(fromOwner??base[d.id]?.manifests?.public);
   const planned=targets.get(d.id)??d.old;
   if(!online)fail('ARK-3201','Steam 未返回可核实的清单编号。请检查游戏权限，稍后重试。',d,planned);
   if(online===planned)continue;
   if(!jobs){
     changed.push({...d,target:online});
     continue;
   }
   if(!targets.has(d.id))fail('ARK-3202','本机缺少该内容库的更新计划。请让 Steam 完成更新准备再暂停。仍缺失时请用 Steam 更新。',d,planned,online);
   fail('ARK-3203','本机计划与在线目标清单编号不同。请重新准备更新，反复不一致时改用 Steam。',d,planned,online);
 }
 if(!jobs)return {build,changed};
}
module.exports={checkRemote,compareLocal,publicPlan};
