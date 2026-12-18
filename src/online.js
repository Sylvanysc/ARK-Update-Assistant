'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {check} = require('./local');
const {codeOf} = require('./diagnostics');
const E = require('./engine');
const net = require('./connection');
const {publicPlan} = require('./manifest-check');

function eligible(g, steamRunning=false) {
  check(g.branch === 'public', '在线规划仅支持 Steam 公开分支。','ARK-1105');
  const flags=g.flags;
  check(Number.isSafeInteger(flags) && flags>0 && flags<=0xffffffff && (flags&4) &&
    (!(flags & (1|8|128|2048)) || (flags===678 && g.interrupted && g.emptyTransfer)),
    'Steam 未确认游戏安装完整，请在客户端检查安装或验证文件。','ARK-1109');
  // 1556 lacks the UpdateRequired bit. Never infer an untouched transfer
  // from absent counters. The online plan still needs a fresh public target.
  if (flags===1558 || flags===1556) {
    check(!steamRunning,'Steam 已暂停更新。请保持暂停，完全退出 Steam 和游戏后重新检测。','ARK-1109');
    check(flags!==1556 || g.emptyTransfer===true,
      '无法确认 Steam 尚未下载或暂存数据。请在 Steam 下载页检查进度，已有进度时请由 Steam 完成更新。','ARK-1109');
  } else {
    check(!(flags&16),'Steam 标记游戏数据已锁定，请在客户端检查安装状态。','ARK-1109');
  }
  check(!(flags & (131072|262144|2097152|4194304)) &&
    (!(flags & (524288|1048576)) || (flags&512)),
    'Steam 仍在处理游戏文件。请等待操作完成，暂停下载并退出 Steam 后重新检测。','ARK-1109');
  check(/^[1-9]\d{0,19}$/.test(g.build),'安装版本号无效，请在 Steam 检查游戏安装。','ARK-1109');
  check(g.depots.length && g.depots.every(d =>
    Number.isSafeInteger(d.id) && d.id>0 && /^[1-9]\d{0,19}$/.test(d.old) &&
    BigInt(d.old)<=0xffffffffffffffffn),
    '已安装内容库的编号或清单无效，请在 Steam 验证游戏文件。','ARK-1109');
}

async function previous(client,d,gate) {
  let result;
  try {
    result=await net.fetchManifest(client,{...d,target:d.old},gate);
  } catch (error) {
    if (!['ARK-3104','HTTP 404','HTTP 410','Steam EResult 9','Steam EResult 15'].includes(codeOf(error))) throw error;
    check(false,'无法获取旧版官方清单。请核对账号权限，或选择「备用方案 · Steam 预下载」。','ARK-3207');
  }
  const size=result.manifest.files.reduce((total,f)=>total+((f.flags&64)?0:f.size),0);
  check(Number.isSafeInteger(size) && size===d.size,'清单文件大小与安装记录不一致，请使用 Steam 验证游戏。','ARK-3205');
  return result;
}

// No pending Steam download, marker, or cached target is required. Fetch both
// versions through the authenticated HTTPS path. Never infer a deletion from a
// missing depot, and never fall back to a local manifest on a remote mismatch.
async function discover(client, installation, gate, progress) {
  eligible(installation);
  let index;
  const apps = await net.readMetadata(client,installation,gate,net.metadata,
    data=>{ index=publicPlan(installation,data); });
  const {build,changed} = index;
  const g = {...installation, target:build,
    work:path.join(path.dirname(installation.work),installation.build+'-'+build)};
  E.checkRecovery(g);
  if (BigInt(build)>=BigInt(g.build) && !changed.length) {
    check(!g.interrupted && !fs.existsSync(path.join(g.work,'started.json')),
      '上次计划与当前版本不一致，请用 Steam 修复','ARK-2002');
    return {g, current:true, syncRecord:build!==g.build};
  }
  check(BigInt(build)>BigInt(g.build) && changed.length>0,
    '公开版本与已安装清单不一致，无法安全生成计划。请使用 Steam 验证游戏。','ARK-3206');
  progress(g,changed);
  const jobs=[], witnesses=[];
  for (const d of changed) {
    const source = await previous(client,d,gate);
    const target = await net.fetchManifest(client,d,gate);
    check(target.manifest.files.some(f=>!(f.flags&64) && f.size>0) || d.size===0,
      '目标内容库为空，已停止。请使用 Steam 验证游戏。','ARK-3205');
    const job = E.makeJob(d,source.manifest,target.manifest);
    check(job.sourceHash===source.hash && job.targetHash===target.hash,
      '清单编号不匹配','ARK-3205');
    jobs.push(job);
  }
  E.checkRemote(g,jobs,apps);
  if (jobs.some(j=>j.layout.length)) {
    for (const installed of g.depots) {
      if (jobs.some(j=>j.d.id===installed.id)) continue;
      const d={...installed,target:installed.old};
      const {manifest,hash}=await previous(client,d,gate);
      witnesses.push({d,targetHash:hash,ownership:manifest.files
        .filter(f=>!(f.flags&64)).map(f=>f.filename.toLowerCase())});
    }
  }
  E.validatePlan(g,jobs,witnesses);
  const totals=E.summarize(jobs);
  check(totals.verify>0 || jobs.some(j=>j.layout.length),
    '公开版本与已安装清单不一致，无法安全生成计划。请使用 Steam 验证游戏。','ARK-3206');
  return {g, plan:{jobs,witnesses,totals}};
}
module.exports={eligible,discover};
