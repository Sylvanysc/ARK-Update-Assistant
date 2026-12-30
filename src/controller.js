'use strict';
const path = require('node:path'),
  fs = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const L = require('./local'),
  E = require('./engine'),
  net = require('./connection');
const { check } = L;
const scratch = require('./stash');
const layout = require('./layout');
const reuse = require('./reuse');
const desktop=require('./desktop'), recovery=require('./recovery');
const online = require('./online');
const { version, diagnostic } = require('./diagnostics');
const network = require('./network');
const backups = require('./backup');
const health = require('./mod-health');
const history = require('./history');
const { products, localCatalog, enrichCatalog } = require('./catalog');
const { windowsLanguage, resolveLanguage } = require('./language');
function create(profile = require('./profile').profile(), locale = windowsLanguage(), metrics = null) {
  const mode = profile.language();
  const s = {
    metrics: metrics?.state ?? {total:null,status:'cached'},
    demoCatalog: products,
    backup: { folder: profile.backupFolder(), status: 'idle' },
    trace: [],
    languageMode: mode,
    language: resolveLanguage(mode, locale),
    version,
    diagnostic: null,
    phase: 'scan',
    mode: 'client',
    log: [],
    time: 0,
    authorized: false,
    steam: {},
    busy: false,
    saved: profile.saved(),
    noticeHidden: profile.dismissed(),
    alert: '',
  };
  s.noticeRequired = !s.noticeHidden;
  function refreshRoute() {
    try {
      const config = profile.network();
      s.network = { ...config, label: network.describe(config) };
    } catch {
      s.network = { mode: 'system', address: '', label: '设置异常，请重新保存' };
    }
  }
  function configure(value) {
    check(!s.busy && !s.noticeRequired, '请在空闲时设置网络。');
    const config = network.normalize(value);
    profile.saveNetwork(config);
    s.probe=null;
    refreshRoute();
    log('网络设置已保存 · ' + s.network.label);
  }
  refreshRoute();
  let restorePlan;
  let g, plan, ctx, inspection, selected, preview;
  const api = { state: s, action, configure, syncMetrics,
    appearance: () => profile.appearance(),
    saveAppearance: value => profile.saveAppearance(value),
  };
  const releases=require('./metrics').releaseChecker(profile,version);
  s.release=releases.state;
  let nextRead=0,nextRelease=0;
  function syncMetrics() {
    if(!metrics || s.busy || s.noticeRequired || Date.now()<nextRead) return;
    if(Date.now()>=nextRelease){
      nextRelease=Date.now()+6*3600000;
      void releases.refresh();
    }
    nextRead=Date.now()+60*60000;
    void metrics.refresh().then(()=>{
      if(s.metrics.status==='offline') nextRead=Date.now()+5*60000;
    });
  }
  async function manageCache(clean) {
    s.busy = true;
    s.history = {status:clean?'cleaning':'checking'};
    try {
      const result = clean ? await history.clean(g,preview) : await history.inspect(g);
      preview = clean ? null : result;
      const {bytes,removed,skipped,protectedJobs} = result;
      s.history = {bytes,removed,skipped,protectedJobs,status:clean?'done':'preview'};
      if (clean) {
        clearInspection();
        const free = health.disk(g.root)?.free;
        if (free != null) s.install.free = free;
      }
    } catch {
      preview = null;
      s.history = {status:'failed'};
    } finally { s.busy = false; }
  }
  async function inspectMods() {
    const job = Symbol();
    inspection = job;
    s.checkingMods = true;
    s.modError = false;
    try {
      const result = await health.inspect(g);
      if (inspection !== job) return;
      s.modHealth = { ...result, at: Date.now() };
      if (result.game) s.install.free = result.game.free;
    } catch {
      if (inspection === job) s.modError = true;
    } finally {
      if (inspection === job) s.checkingMods = false;
    }
  }
  function clearInspection() {
    inspection = null;
    s.modHealth = null;
    s.checkingMods = s.modError = false;
  }
  async function restoreGame(confirm) {
    const R = require('./restore');
    const prev = restorePlan;
    restorePlan = null;
    const view = s.restore = {status:confirm?'copying':'choosing'};
    s.busy = true;
    try {
      if (!confirm) {
        const folder = await backups.choose(s.language,'restore',s.backup.folder);
        if (!folder) { s.restore=null; return; }
        view.status='checking';
        restorePlan=await R.inspect(g,folder);
        view.summary=restorePlan.summary;
        view.status='ready';
        return;
      }
      view.result=await R.restore(g,prev,p=>{view.progress=p;});
      view.status='done';
      s.backup={folder:s.backup.folder,status:'idle'};
      clearInspection();
      try { const d=fs.statfsSync(g.root); s.install.free=d.bavail*d.bsize; } catch {}
      log('存档恢复完成。');
    } catch (e) {
      view.status='failed';
      view.previous=e.previous;
      view.error=e.backupCode || (e.code==='ENOSPC'?'space':'failed');
    } finally { s.busy=false; }
  }
  async function saveGame(pickOnly) {
    const b = s.backup;
    const wasBusy = s.busy;
    s.busy = true;
    b.error = '';
    b.result = null;
    b.progress = null;
    try {
      if (pickOnly || !b.folder) {
        b.status = 'choosing';
        const selected = await backups.choose(s.language);
        if (!selected) { b.status = 'idle'; return; }
        b.folder = backups.destination(g.root, selected);
        b.status = 'idle';
        if (pickOnly) return;
      }
      b.status = 'copying';
      b.result = await backups.snapshot(g, b.folder, (progress) => { b.progress = progress; });
      b.status = 'verified';
      try { profile.saveBackupFolder(b.folder); } catch { b.error = 'preference'; }
      log('存档备份已校验。');
    } catch (error) {
      b.status = 'failed';
      b.error = error.backupCode || (error.code === 'ENOSPC' ? 'space' : 'failed');
    } finally {
      s.busy = wasBusy;
    }
  }
  // Keep anomalous installs and retries on the full pre-review path.
  // A clean estimate authorizes no writes or requests. Reconcile after
  // consent and ask again if the repair exceeds the approved budget.
  function quickReview(){
    return [4,6,516,518].includes(g.flags) && (g.emptyTransfer ||
      (g.flags===4 && g.downloadedBytes===null && !g.stagedBytes && !g.pending)) &&
      !g.partial && !g.interrupted && !g.missingExe && !g.reconcile &&
      !plan.audit?.length && !fs.existsSync(path.join(g.work,'started.json')) &&
      plan.jobs.every(j=>!j.localSource && !j.d.marker && !j.suspect?.size &&
        !j.restored?.length && !j.rebuilt && !j.refs?.size && !j.audited &&
        !j.layout.some(r=>r.kind!=='added'));
  }
  function waitForConfirmation(revised=false) {
    s.qr = null;
    if(!revised)s.backup = { folder: s.backup.folder, status: 'idle' };
    phase('review', revised?'核对时发现额外修复需求，请确认新的下载量和空间预留。':s.mode==='client'?'请确认备份选择。下载完成后将正常退出 Steam，再写入游戏。':'授权成功。请选择是否备份存档，然后确认更新。');
    return new Promise((resolve, reject) => {
      const timer = setInterval(() => {
        if (['copying', 'choosing'].includes(s.backup.status)) return;
        clearInterval(timer);
        ctx.confirm = null;
        reject(Error('确认已超时。未开始更新，请重新授权。'));
      }, 15 * 60 * 1000);
      ctx.confirm = () => {
        ctx.confirm = null;
        clearInterval(timer);
        resolve();
      };
    });
  }
  function log(text,directory) {
    s.log.unshift({ at: new Date().toLocaleTimeString('zh-CN', { hour12: false }), text, directory });
    s.log.length = Math.min(s.log.length, 80);
  }
  function phase(p, msg) {
    if ((p === 'auth') !== (s.phase === 'auth')) api.onAuth?.(p === 'auth',ctx?.passwordPrompt===true);
    s.phase = p;
    s.message = msg;
    s.time = Date.now();
    s.speed = 0;
    log(msg);
  }
  function reset() {
    s.trace = [];
    s.diagnostic = null;
    s.done = { download: 0, patch: 0, verify: 0, old: 0 };
    s.depot = null;
    s.paused = false;
    s.qr = null;
    s.authorized = false;
  }
  async function scan(reuseStatus = false) {
    reset();
    preview = null;
    s.history = null;
    s.alert = '';
    delete s.reconcile;
    delete s.repair;
    delete s.reusedStage;
    delete s.reuseScan;
    delete s.failedFile;
    delete s.writeFile;
    delete s.localSource;
    s.prep = {libraries:0,skipped:0};
    s.manifestCheck=s.comparison=null;
    s.choices = [];
    s.manual = !!selected;
    s.gameRoot = null;
    s.picking = false;
    clearInspection();
    s.updateSpace = null;
    refreshRoute();
    s.saved = profile.saved();
    restorePlan = null;
    s.restore = null;
    s.install = null;
    s.catalog = [];
    s.totals = null;
    s.recovery = false;
    g = null;
    plan = null;
    // The folder selection is display-only. update() always rechecks live processes.
    if (!reuseStatus || typeof s.steam.steam !== 'boolean') s.steam = L.client();
    try {
      g = L.locate({selected,report:s.prep,repair:s.mode!=='legacy'});
    } catch(e) {
      if (e.code === 'ARK-1004') s.choices = e.choices;
      throw e;
    }
    if (!g) {
      s.diagnostic = diagnostic('scan',{code:'ARK-1002'});
      if(s.prep.missingExe)return phase('missing','已找到安装记录，但缺少 ArkAscended.exe。请检查剩余空间，并在 Steam 验证游戏文件。');
      return phase('missing', '没有找到 Steam 版 ARK，请检查库目录或在 Steam 中完成安装。');
    }
    s.prep.installed = true;
    s.prep.depots = g.depots.length;
    s.prep.pending = g.pending;
    if (s.prep.skipped) log('已跳过异常的 Steam 游戏库。');
    s.updateSpace = profile.updateSpace(g.build);
    let baseInfo;
    s.catalog = localCatalog(g, info => { baseInfo=info; });
    s.install = {
      flags: Number.isSafeInteger(g.flags) ? g.flags : null,
      build: g.build,
      target: g.target,
      size: g.size,
      volume: g.volume,
      capacity: g.capacity,
      free: g.free,
      depots: g.depots.map((d) => ({ ...d })),
    };
    L.installPath(g.root, true);
    s.gameRoot = g.root;
    if (s.mode==='client') {
      const optional=desktop.optionalDlc(g,s.catalog);
      if(optional){
        s.install.optionalDlc=optional;
        return phase('current','本体和已安装内容与本机 Steam 记录一致。可在 Steam 管理新增 DLC。');
      }
      g.reconcile=online.idleRepair(g,s.steam.game);
      if(online.pausedRepair(g,false) && !s.steam.game){
        s.mode='online';
        g.partial=g.reconcile=true;
        online.eligible(g,false,true);
        return phase('online','检测到暂停的部分更新。请完全退出 Steam，使用独立下载核对并补齐缺块。');
      }
      online.eligible(g,g.flags===534 && s.steam.game,g.reconcile);
      const result=desktop.discover(g);
      if(result.syncRecord)return phase('current','公开版本已变化，已安装的内容清单未变。无需下载游戏文件，请让 Steam 同步版本记录。');
      if(result.current)return phase('current','本机 Steam 缓存与已安装版本一致。可切换独立下载在线核对。');
      g=result.g;
      plan=result.plan;
      if(fs.existsSync(path.join(g.work,'started.json')))await inspectSources(true);
      reportMissing();
      s.install.target=g.target;
      s.prep.target=s.prep.pending=s.prep.manifests=true;
      if(await showPlan(true)) phase('ready',s.recovery?'发现未完成的写入。确认后将核验缓存并恢复更新。':
        '使用已登录的 Steam 下载，无需再次扫码。请暂停 Steam 中的 ARK 更新并退出游戏。');
      return;
    }
    if (s.mode==='online') {
      g.partial=online.pausedRepair(g,s.steam.steam||s.steam.game);
      g.reconcile=!!g.partial || online.idleRepair(g,s.steam.game);
      online.eligible(g,s.steam.steam,g.reconcile);
      s.prep.pending=false;
      s.install.target=g.build;
      if (g.flags===1558 || g.flags===1556 || g.flags===534) return phase('online','检测到已暂停的 Steam 更新。登录后将核对官方清单，写入前还会检查文件锁和原文件。');
      return phase('online','无需在 Steam 预下载。退出游戏和 Steam 后登录，获取官方清单并计算所需空间。');
    }
    if(g.flags&16) online.eligible(g,s.steam.steam);
    check(!(g.flags & (16|131072|262144|2097152|4194304)),
      'Steam 标记文件已锁定或正在处理。请退出 Steam 后切回在线规划并重新检测。','ARK-1109');
    if (!g.pending) {
      if (g.flags !== 4) {
        s.diagnostic = diagnostic('scan',{code:'ARK-1109'});
        return phase('blocked','Steam 报告安装状态异常，请先在客户端检查游戏。');
      }
      return phase('current', '已安装版本与本机 Steam 记录一致。');
    }
    // Reuse the existing scan. No extra appinfo read or directory walk.
    plan = E.localPlan(g,s.prep, markers => {
      s.manifestCheck=require('./manifest-check').compareLocal(g,markers,baseInfo);
    });
    if(plan.jobs.some(j=>j.refs?.size)){
      const reserve=plan.totals.reserve-E.summarize(plan.jobs).reserve;
      s.repair=await reuse.inspect(g,plan.jobs,async()=>{});
      plan.totals=E.summarize(plan.jobs);
      plan.totals.reserve+=reserve;
    }
    if (await showPlan()) phase(
      'ready',
      s.recovery
        ? '发现上次未完成的写入。核对版本后可继续修复。'
        : '已生成本机更新计划，请退出 Steam 和游戏，再授权下载。',
    );
  }
  function reportMissing(){
    const missing=plan.jobs.reduce((n,j)=>n+(j.restored?.length||0),0);
    if(missing)s.reconcile={missing};
  }
  async function inspectSources(recover=false,reviewed){
    const reserve=plan.totals.reserve-E.summarize(plan.jobs).reserve;
    if(!recover){
      phase('old','正在检查本次补丁涉及的文件，复用已更新的数据块。');
      s.done.old=0;
    }
    const audit=!!(g.flags&(32|128));
    if(!recover){
      s.totals=plan.totals;
      s.totals.old=plan.jobs.reduce((sum,j)=>sum+(audit?
        j.manifests.oldM.files.reduce((n,f)=>n+f.size,0):j.plan.files.reduce((n,f)=>n+f.oldSize,0)),0);
    }
    let stamp=0;
    s.repair=await E.repairSources(g,plan.jobs,recover?async()=>{}:gate,(n,d,file)=>{
      if(!recover){
        s.done.old+=n;
        if(Date.now()-stamp>300){
          s.time=stamp=Date.now();
          s.trace.push({at:stamp,file:path.basename(file).slice(0,240),phase:'old',depot:d.id,done:s.done.old});
          if(s.trace.length>80)s.trace.shift();
        }
      }
    },{audit,recover,reviewed,resumeDir:profile.resumeDir,onProbe:info=>{
      if(!recover)s.reuseScan=info;
    }});
    delete s.reuseScan;
    if(recover){
      const resumeGate=ctx?gate:async()=>{};
      await layout.resumeAdditions(g,plan,resumeGate);
      await reuse.alreadyWritten(g,plan.jobs,resumeGate,profile.resumeDir);
    }
    if(s.repair.staged)s.reusedStage=s.repair.staged;
    if(s.repair.skipped)log('已复用未变化文件的校验记录。');
    if(!recover)s.done.old=0;
    E.validatePlan(g,plan.jobs,plan.witnesses);
    plan.totals=E.summarize(plan.jobs);
    plan.totals.reserve+=reserve;
    const disk=fs.statfsSync(g.root);
    g.free=s.install.free=disk.bavail*disk.bsize;
  }
  async function showPlan(estimate=false) {
    g.durable=true;
    s.recovery = fs.existsSync(path.join(g.work,'started.json'));
    recovery.prepare(g,plan,s.recovery);
    s.totals = plan.totals;
    for (const d of s.install.depots) {
      const j = plan.jobs.find((x) => x.d.id === d.id);
      if (j && (j.plan.files.length || j.layout?.length))
        Object.assign(d, { counts: j.counts, files: j.plan.files.length + (j.layout?.length || 0) });
    }
    s.totals.old = (plan.audit||[]).reduce((n,f)=>n+f.size,0)+plan.jobs.reduce(
      (sum, j) => sum + j.plan.files.reduce((n, f) => n + f.oldSize, 0) +
        (j.layout || []).reduce((n,r)=>n+(r.from ? r.size : 0),0),
      0,
    );
    Object.assign(s.totals,await E.space(g,plan,s.recovery));
    // Recheck partial installs before rejecting an estimate. The final
    // plan must always fit before confirmation and again before writing.
    if(estimate && !s.recovery && g.free<s.totals.needed && plan.jobs.some(j=>j.plan.files.length)){
      s.prep.space=false;
      return true;
    }
    if (g.free < s.totals.needed) {
      s.diagnostic = diagnostic('scan',{code:'ARK-2001'});
      return phase('blocked', '游戏盘剩余空间不足，请释放空间后重新检测。');
    }
    s.prep.space = true;
    return true;
  }
  function transaction() {
    E.checkRecovery(g);
    const {jobs}=plan;
    const record=E.buildRecord(g,jobs);
    const marker=path.join(g.work,'started.json');
    const identity=E.identityOf(plan);
    if (s.recovery) L.plain(marker);
    check(fs.existsSync(marker)===s.recovery &&
      (!s.recovery || fs.readFileSync(marker,'utf8')===identity),
      '上次计划与当前版本不一致，请用 Steam 修复','ARK-2002');
    E.validateSource(g,jobs,s.recovery,true);
    return {record,marker,identity};
  }
  async function gate() {
    while (ctx.paused && !ctx.cancel) await delay(250);
    if (ctx.cancel) throw Error('已取消任务，保留已下载的数据块。');
  }
  function counter(type) {
    let t = Date.now(),
      prev = s.done[type];
    return (n, d, filename) => {
      s.done[type] += n;
      if (d) s.depot = d.id;
      const now = Date.now();
      if (filename) {
        const file = path.win32.basename(filename).slice(0, 240);
        const last = s.trace.at(-1);
        if (last?.file !== file || last.phase !== type || now - last.at >= 650) {
          s.trace.push({ at: now, phase: type, file, depot: d.id, done: s.done[type] });
          if (s.trace.length > 80) s.trace.shift();
        }
      }
      if (type!=='download' && now - t >= 1000) {
        s.speed = ((s.done[type] - prev) * 1000) / (now - t);
        t = now;
        prev = s.done[type];
      }
    };
  }
  async function update(remember,method){
    try{return await attempt(remember,method);}
    catch(e){
      // Only the client has a complete local plan without a new sign-in.
      // Recover once through the normal journal path, never repeat an unacknowledged write.
      if(!e.writerLost || s.mode!=='client' || s.phase!=='patch')throw e;
      const previous=g,identity=E.identityOf(plan),budget=s.totals.needed;
      try{
        E.checkIdle(previous);
        phase('patch','写入进程意外退出，正在核对本地缓存和恢复记录。');
        await scan();
        if(s.phase!=='ready' || !s.recovery || s.mode!=='client' ||
           g.root!==previous.root || g.work!==previous.work || g.file!==previous.file ||
           g.text!==previous.text || g.target!==previous.target || E.identityOf(plan)!==identity ||
           s.totals.cache>s.totals.cached || !(s.totals.needed<=budget))throw e;
        E.checkIdle(g);
      }catch{
        s.phase='patch';
        throw e;
      }
      phase('patch','恢复记录匹配，正在使用本地数据继续写入。');
      return attempt(false,'qr',true);
    }
  }
  async function attempt(remember, method, localResume=false) {
    s.alert = '';
    const direct = s.mode==='online', viaSteam=s.mode==='client';
    if(localResume)E.checkIdle(g);
    const idlePhase = direct ? 'online' : 'ready';
    s.steam = L.client();
    if (viaSteam) {
      if(s.steam.game)throw desktop.problem(3302);
      desktop.snapshot(g,plan);
    } else if (s.steam.game || s.steam.steam) {
      phase(idlePhase, '请从系统托盘退出 Steam，并关闭 ARK 后再试。');
      return;
    }
    if(!viaSteam)E.checkIdle(g);
    L.folder(direct ? path.dirname(g.work) : g.work);
    const lock = path.join(path.dirname(g.work), 'update.instance');
    if (fs.existsSync(lock)) {
      L.plain(lock);
      const pid = Number(fs.readFileSync(lock, 'utf8'));
      if (Number.isInteger(pid) && pid > 0) {
        let alive = true;
        try {
          process.kill(pid, 0);
        } catch (e) {
          if (e.code === 'ESRCH') alive = false;
        }
        check(!alive, '已有更新任务运行中。');
      }
      fs.unlinkSync(lock);
    }
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
    let guard, finalGuard, scratchFile;
    ctx = { cancel: false, paused: false, pauseEpoch:0, get language() { return s.language; } };
    try {
      let txInfo,quick=viaSteam && !s.recovery && s.prep.space && !s.totals.cached &&
        s.steam.active && quickReview();
      if(viaSteam && !s.recovery && !quick){
        await inspectSources();
        if(!await showPlan())return;
        desktop.snapshot(g,plan);
      }
      if(viaSteam && !s.steam.active && s.totals.cache>s.totals.cached)throw desktop.problem(3302);
      if (!direct) txInfo=transaction();
      const config=viaSteam ? null : profile.network();
      let client;
      if(!viaSteam){
        const route = network.resolveRoute(config);
        ctx.httpChunks = config.mode==='direct' && config.httpChunks===true && !route.proxy && !route.pac;
        ctx.directoryReport = row=>log('内容目录',row);
        s.network.label = route.label;
        log('本次网络 · ' + route.label);
        if (route.directChunks) log('游戏数据块使用直连。');
        ctx.network = network.activate(route);
        ctx.passwordPrompt=method==='password';
        phase(
          'auth',
          method === 'password'
            ? '请切换到助手控制台登录。'
            : remember && profile.saved()
              ? '正在使用助手保存的授权自动登录。'
              : '等待 Steam Guard 扫码授权。',
        );
        client = await net.signIn(
          ctx,
          (qr) => {
            s.qr = qr;
          },
          {
            profile,
            remember,
            method,
            report(message, warn) {
              s.saved = profile.saved();
              if (warn) s.alert = message;
              else if (s.phase === 'auth') s.message = message;
              log(message);
            },
          },
        );
        s.authorized = true;
        await gate();
        if (direct) {
          s.qr=null;
          phase('metadata','正在查询公开版本并核对已安装内容库的官方清单。');
          const found=await online.discover(client,g,gate,(next,changes)=>{
            s.install.target=next.target;
            s.prep.pending=true;
            s.prep.target=true;
            const depot=g.depots.find(d=>d.id===2399831);
            const planned=changes.find(d=>d.id===2399831)?.target || depot.old;
            s.comparison={depot:'2399831',build:next.target,installed:depot.old,planned,online:planned};
          });
          await gate();
          E.checkIdle(g);
          if (found.current) {
            s.install.target=found.g.target;
            s.prep.target=true;
            if (found.syncRecord) return phase('current','公开版本已变化，已安装的内容清单未变。无需下载游戏文件，请让 Steam 同步版本记录。');
            return phase('current','已在线核对，本体和已安装的 DLC 均为最新版本。');
          }
          g=found.g;
          plan=found.plan;
          reportMissing();
          const resuming=fs.existsSync(path.join(g.work,'started.json'));
          quick=!resuming && quickReview() && plan.totals.reserve<=g.free;
          if(!quick && (resuming || g.emptyTransfer || g.partial || !(g.flags&16) || plan.jobs.some(j=>j.refs?.size)))
            await inspectSources(resuming);
          s.localSource=plan.jobs.some(job=>job.localSource);
          if(s.localSource)log('旧版清单取自 Steam 本机缓存，目标清单已在线核对。');
          L.folder(g.work);
          s.prep.manifests=true;
          const disk=fs.statfsSync(g.root);
          g.free=s.install.free=disk.bavail*disk.bsize;
          if(quick){
            await showPlan(true);
            if(!s.prep.space || s.totals.cached){quick=false;await inspectSources();}
          }
          if(!quick && !await showPlan())return;
          txInfo=transaction();
        }
      }
      // Preserve the review boundary without reading the file contents.
      const reviewed=quick?new Map():null;
      if(reviewed)for(const j of plan.jobs)for(const f of j.plan.files){
        reviewed.set(f.filename,L.plainExact(L.confined(g.root,f.filename)));
      }
      if(!localResume)await waitForConfirmation();
      if(quick && !ctx.cancel){
        await gate();
        if(viaSteam)desktop.snapshot(g,plan);else E.checkIdle(g);
        const {download,needed,cache}=s.totals;
        check(!fs.existsSync(txInfo.marker),'上次计划与当前版本不一致，请用 Steam 修复','ARK-2002');
        await inspectSources(false,reviewed);
        reviewed.clear();
        if(!await showPlan())return;
        check(!s.recovery,'上次计划与当前版本不一致，请用 Steam 修复','ARK-2002');
        txInfo=transaction();
        if(s.totals.download>download || s.totals.needed>needed || s.totals.cache>cache)
          await waitForConfirmation(true);
      }
      const {jobs}=plan;
      const {record,marker,identity}=txInfo;
      if (ctx.cancel) {
        if (direct) {
          plan=null;
          s.recovery=false;
          s.totals=s.comparison=null;
          s.install.target=g.build;
          for (const d of s.install.depots) { delete d.counts; delete d.files; }
          s.prep.pending=false;
          delete s.prep.manifests;
          delete s.prep.space;
        }
        phase(idlePhase, '已取消本次更新，未开始下载或写入。');
        return;
      }
      await gate();
      if(viaSteam)desktop.snapshot(g,plan);else E.checkIdle(g);
      reuse.validate(g,jobs);
      const free = fs.statfsSync(g.root);
      const before = free.bavail * free.bsize;
      check(before >= (await E.space(g,plan,s.recovery)).needed,
        '游戏盘剩余空间不足，请释放空间后重新检测。','ARK-2001');
      let fetch;
      if(viaSteam){
        fetch=async(d,hash)=>{
          // Do not reopen Steam while the game is being written.
          L.atomic(path.join(g.work,String(d.id),'repair.sha'),hash);
          throw desktop.problem(3307);
        };
      } else {
        phase('metadata', '核对公开版本和每个已安装 DLC 的清单。');
        const apps = await net.checkedMetadata(client,g,jobs,gate);
        if (!direct) await net.verifyManifests(client, layout.manifestChecks(jobs,plan.witnesses), gate);
        s.catalog = await enrichCatalog(s.catalog, g.depots, apps, client);
        fetch = net.downloader(client, {
          report:log, slowSwitch:config.slowSwitch!==false, paused:()=>s.paused, pauseEpoch:()=>ctx?.pauseEpoch,
        });
      }
      await gate();
      phase('download', '正在下载并校验增量数据。');
      const downloaded=counter('download'), rate=E.downloadMeter();
      ctx.resetRate=()=>{ s.speed=rate(0,true); };
      let lastDelivery=Date.now();
      const tick=setInterval(()=>{
        s.speed=rate(0,s.paused);
        if(s.paused || !s.downloadWindow)lastDelivery=Date.now();
        if(viaSteam)s.deliveryLag=Math.floor((Date.now()-lastDelivery)/1000);
      },1000);
      try {
        const progress=(n,d,file,received)=>{
          lastDelivery=Date.now();
          downloaded(n,d,file);
          s.speed=rate(received,s.paused);
        };
        const windowChanged=n=>{s.downloadWindow=n;};
        if(localResume){
          let checked=0;
          for(const j of jobs)for(const op of j.downloads.values()){
            if(++checked%32===0)await delay(0);
            check(E.cached(g,j,op),'下载缓存损坏','ARK-4005');
            progress(op.compressed,j.d,op.file,0);
            await gate();
          }
        }else if(viaSteam){
          const reported=new Set();
          const messages={
            silent:'部分数据块未按时返回，正在自动重试。',
            invalid:'部分数据块不完整或校验失败，正在自动重试。',
            command:'Steam 下载命令未正常返回，正在检查已收到的数据。',
            tail:'正在补取先前未收到的数据块。'
          };
          const report=reason=>{
            if(!reported.has(reason)){log(messages[reason]);reported.add(reason);}
          };
          await desktop.download(g,jobs,progress,gate,windowChanged,{
            resumeDir:profile.resumeDir,report,onRetry:active=>{s.retrying=active;}
          });
        }
        else {
          let staged=0;
          await E.prefetch(g,jobs,fetch,progress,gate,windowChanged,{...config,resumeDir:profile.resumeDir,onStage:n=>{staged+=n;}});
          if(staged)s.reusedStage=(s.reusedStage||0)+staged;
        }
      } finally {
        delete ctx.resetRate;
        clearInterval(tick);
        delete s.retrying;
        delete s.deliveryLag;
        delete s.downloadWindow;
      }
      await gate();
      s.depot = null;
      if(viaSteam && !localResume){
        phase('metadata','下载已校验。正在正常退出 Steam 并复核安装记录…');
        desktop.snapshot(g,plan);
        await desktop.shutdown(g,gate);
        s.steam=L.client();
        await gate();
        desktop.snapshot(g,plan);
        for(const {d} of jobs)if(d.marker&&!fs.existsSync(path.join(g.apps,'downloading',d.marker)))delete d.marker;
      }
      E.checkIdle(g);
      transaction();
      reuse.validate(g,jobs);
      if(s.recovery)await recovery.rebuild(g,jobs,gate);
      E.validateSource(g, jobs, s.recovery);
      phase('locking','正在启动写入进程并检查文件占用。');
      guard = await E.guardFiles(g, jobs, {
        retryMs:30000, gate, cancelled:()=>ctx.cancel,
        recheck(){ E.checkIdle(g); reuse.validate(g,jobs); },
        onRetry(e){
          const msg=e.code==='ARK-4002'?'文件暂时被占用，正在自动重试。可关闭占用程序，无需重新下载。':'写入进程没有响应，正在重新启动。';
          if(s.message!==msg)phase('locking',msg);
        }
      });
      await gate();
      E.validateSource(g, jobs, s.recovery);
      if (!s.recovery) phase('old', '在写入之前核对原文件，可能需要几分钟。');
      const next = counter('old');
      if(plan.audit?.length){
        phase('old','正在检查 Steam 标记异常的安装，核对未变更文件。');
        await desktop.verifyUnchanged(g,plan,next,gate);
      }
      if (!s.recovery) {
        await E.verifyOld(g, jobs, async (n, d, file) => {
          next(n, d, file);
          await gate();
        },guard);
      }
      await gate();
      E.checkIdle(g);
      const tx = await layout.prepare(g,jobs,identity,s.recovery,E.digest,next,gate);
      await gate();
      E.preserveMarkers(g, jobs);
      const space = fs.statfsSync(g.root);
      check(space.bavail * space.bsize >= (await E.space(g,plan,s.recovery,true)).needed,
        '游戏盘空间不足，未开始写入。','ARK-2001');
      scratchFile = scratch.open(g, plan.totals.spill, plan.totals.margin);
      E.checkIdle(g);
      if (!s.recovery) {
        L.atomic(path.join(g.work, 'appmanifest.backup'), g.text);
        L.atomic(marker, identity);
      }
      guard.check();
      phase('patch', '正在原地写入，请勿退出、关机或启动 Steam。');
      const progress = counter('patch');
      for(const j of jobs)if(j.refs?.size)j.reader={};
      await layout.stage(tx,g,E.cached,E.digest,progress);
      // Structural additions are already staged. A job grows its own files
      // before stashing, so only later in-place growth still needs reserving.
      const growth=jobs.map(j=>j.plan.files.reduce((n,f)=>n+Math.max(0,f.size-f.oldSize),0));
      let remaining=growth.reduce((n,v)=>n+v,plan.totals.margin);
      for (const [i,job] of jobs.entries()) {
        E.checkIdle(g);
        remaining-=growth[i];
        await E.writeJob(g, job, fetch, progress, s.recovery, guard, scratchFile, remaining);
      }
      for(const j of jobs)reuse.close(j);
      scratchFile?.close();
      phase('verify', '正在逐文件核对新版本哈希，请保持程序运行。');
      const verifyStep = counter('verify');
      await E.verifyNew(g, jobs, verifyStep, profile.resumeDir);
      finalGuard = await layout.install(tx,g,E.digest,verifyStep,E.checkIdle);
      phase('commit', '校验通过，正在提交安装记录。请保持程序运行。');
      E.commit(g, jobs, record, { check() {
        guard.check();
        finalGuard?.check();
        reuse.validateAudited(g,[...jobs,plan]);
      } });
      await finalGuard?.close();
      finalGuard = null;
      await guard.close();
      guard = null;
      s.install.build = g.target;
      for (const item of s.install.depots) {
        const job = jobs.find((j) => j.d.id === item.id);
        if (job) {
          s.install.size += job.size - item.size;
          item.size = job.size;
        }
      }
      s.recovery = false;
      s.depot = null;
      const clean = await E.finishCleanup([
        () => layout.cleanup(tx,E.digest),
        () => recovery.cleanup(g,jobs),
        () => E.cleanup(g,jobs),
        () => fs.unlinkSync(marker),
      ]);
      if (!clean) {
        s.diagnostic = diagnostic('commit',{code:'ARK-5001'});
        s.alert = '更新已完成，部分临时文件未清理。请重新检测后查看缓存管理。';
        log(s.alert);
      }
      require('./resume').clear(profile.resumeDir,g,jobs);
      for(const j of jobs){
        j.verifiedInstall?.flush();
        delete j.verifiedInstall;
      }
      phase('finished', '全部变更文件已校验，可重新打开 Steam。');
      const after = health.disk(g.root)?.free;
      if (after != null) {
        s.install.free = after;
        s.updateSpace = { before, after, at: Date.now() };
        try { profile.saveUpdateSpace(g.target, s.updateSpace); } catch { /* Session-only result. */ }
      }
    } finally {
      delete s.reuseScan;
      s.paused = false;
      s.qr = null;
      s.authorized = false;
      try {
        try {
          for(const j of plan?.jobs||[])reuse.close(j);
          scratchFile?.close();
        } finally { net.logout(ctx); ctx.network?.close(); }
        s.saved = profile.saved();
      } finally {
        ctx = null;
        try { await Promise.all([guard?.close(), finalGuard?.close()]); }
        finally { fs.unlinkSync(lock); }
      }
    }
  }
  async function task(fn) {
    s.busy = true;
    try {
      await fn();
    } catch (e) {
      const wasWrite = ['patch', 'verify', 'commit'].includes(s.phase);
      s.diagnostic = diagnostic(s.phase, e);
      if(e.writeFile)s.writeFile=e.writeFile;
      if(e.code==='ARK-4001' && e.failedFile) s.failedFile=e.failedFile;
      if(e.comparison&&s.phase==='metadata')s.comparison=e.comparison;
      if (!wasWrite && (e.code === 'INSTALL_REDIRECT' || s.phase === 'scan' && /^ARK-/.test(s.diagnostic.code) && s.diagnostic.code === e.code)) {
        phase('blocked', e.message);
        return;
      }
      const reason = net.friendly(e, s.phase);
      phase('error', reason + (wasWrite ? ' 请勿启动游戏。重新检测并恢复，或使用 Steam 修复。' : ''));
    } finally {
      s.busy = false;
    }
  }
  function action(key) {
    if(/^theme-[012]$/.test(key)){profile.saveTheme(key.slice(-1));return;}
    if(key==='check-release'){
      check(!s.busy && !s.noticeRequired,'请先阅读安全声明');
      nextRelease=Date.now()+6*3600000;
      void releases.refresh();
      return;
    }
    if (key === 'mod-check') {
      check(g && s.install && !s.noticeRequired && !s.busy && !s.checkingMods, 'Diagnostics unavailable');
      void inspectMods();
      return;
    }
    const saving = ['choosing', 'copying'].includes(s.backup.status);
    if (key==='restore-pick' || key==='restore-apply') {
      check(g && s.install && !s.busy && !s.checkingMods && !s.noticeRequired && !ctx,'Restore unavailable');
      const apply=key==='restore-apply';
      check(!apply || (restorePlan && s.restore?.status==='ready'),'Select a backup first');
      void restoreGame(apply);
      return;
    }
    if(key==='confirm-backup'){
      check(s.phase==='review' && ctx?.confirm && (s.authorized || s.mode==='client') &&
        !s.noticeRequired && !saving && s.backup.status!=='verified','Confirmation unavailable');
      const confirm=ctx.confirm;
      void saveGame(false).then(()=>{
        if(ctx?.confirm===confirm && !ctx.cancel && s.backup.status==='verified')confirm();
      });
      return;
    }
    if (key === 'backup' || key === 'choose-folder') {
      check(g && !s.noticeRequired && !saving && (!s.busy || (s.phase === 'review' && ctx?.confirm)), 'Backup unavailable');
      void saveGame(key === 'choose-folder');
      return;
    }
    if (key === 'confirm-update' || key === 'confirm-skip' || (key === 'cancel' && s.phase === 'review')) {
      check(s.phase === 'review' && ctx?.confirm && (s.authorized || s.mode==='client') && !saving, 'Confirmation unavailable');
      if (key === 'confirm-update') check(s.backup.status === 'verified', 'Backup not verified');
      if (key === 'cancel') ctx.cancel = true;
      ctx.confirm();
      return;
    }
    if (['lang-system', 'lang-zh', 'lang-en'].includes(key)) {
      const next = key.slice(5);
      profile.saveLanguage(next);
      s.languageMode = next;
      s.language = resolveLanguage(next, locale);
      return;
    }
    if (key === 'notice-once') {
      s.noticeRequired = false;
      return;
    }
    if (key === 'notice-hide' || key === 'notice-reset') {
      profile.dismiss(key === 'notice-hide');
      s.noticeHidden = profile.dismissed();
      s.noticeRequired = false;
      return;
    }
    if (key === 'pause' && s.phase === 'download' && ctx) {
      ctx.paused = s.paused = !ctx.paused;
      ctx.pauseEpoch++;
      ctx.resetRate?.();
      log(s.paused ? '暂停派发新下载，等待在途数据块完成。' : '继续下载。');
      return;
    }
    if (key === 'cancel' && ['auth', 'metadata', 'download', 'old', 'locking'].includes(s.phase) && ctx) {
      ctx.cancel = true;
      ctx.cancelLogin?.();
      return;
    }
    check(!s.busy, '有任务正在运行');
    if (key === 'probe') {
      check(!s.noticeRequired,'请先阅读安全声明');
      s.probe={checking:true};
      void task(async()=>{
        try{
          s.probe=await require('./steam-directory').probe(profile.network());
          for (const row of s.probe.content.attempts||[]) log('内容目录',row);
        }
        catch{s.probe={login:{code:'PROXY'},content:{code:'PROXY'}}}
      });
      return;
    }
    if (key === 'forget') {
      profile.forget();
      s.saved = profile.saved();
      s.alert = '';
      log('已移除本机保存的助手授权。');
      return;
    }
    if (key === 'cache-scan' || key === 'cache-clean') {
      check(g && s.install && !s.noticeRequired && !s.checkingMods && s.phase !== 'finished','Cache unavailable');
      check(key !== 'cache-clean' || preview?.bytes > 0, 'Preview required');
      void manageCache(key === 'cache-clean');
      return;
    }
    if (key === 'pick-game' || key === 'use-current' || key === 'auto-game' || /^select-\d{1,5}$/.test(key)) {
      check(!s.noticeRequired,'请先阅读安全声明');
      check(key !== 'use-current' || s.gameRoot, 'No selection');
      const choice = key==='use-current' ? s.gameRoot : key.startsWith('select-') && s.choices?.[Number(key.slice(7))];
      check(!key.startsWith('select-') || choice,'Invalid selection');
      void task(async () => {
        if (key === 'pick-game') { // Native picker only.
          s.picking = true;
          let value;
          try { value = await backups.choose(s.language,true,g?.root); }
          finally { s.picking = false; }
          if (!value) return;
          selected = value;
        } else selected = choice || undefined;
        phase('scan','正在检查本机 Steam 库。');
        await scan(true);
      });
      return;
    }
    if(key==='retry-client'){
      check(!s.noticeRequired && !s.busy && s.mode==='client' && s.phase==='error' &&
        s.diagnostic?.code==='ARK-3304','Retry unavailable');
      phase('scan','正在检查本机 Steam 库。');
      void task(async()=>{
        await scan();
        if(s.phase==='ready' && s.mode==='client' && plan)await update(false,'qr');
      });
      return;
    }
    if (['scan','scan-client','scan-online','scan-legacy'].includes(key)) {
      if (key!=='scan') s.mode=key.slice(5);
      phase('scan', '正在检查本机 Steam 库。');
      void task(async () => {
        await delay(50);
        await scan();
      });
      return;
    }
    if (
      ['start', 'start-remember', 'start-pw', 'start-pw-save'].includes(key) &&
      (s.phase==='online' && s.mode==='online' || s.phase==='ready' && plan && (s.mode==='legacy' || s.mode==='client' && key==='start'))
    ) {
      check(!s.noticeRequired, '请先阅读安全声明');
      preview = null;
      s.history = null;
      clearInspection();
      void task(() =>
        update(
          key === 'start-remember' || key === 'start-pw-save',
          key.startsWith('start-pw') ? 'password' : 'qr',
        ),
      );
      return;
    }
    if (key === 'steam') {
      L.openSteam();
      return;
    }
    throw Error('当前状态不支持此操作');
  }
  return api;
}
module.exports = { create };
