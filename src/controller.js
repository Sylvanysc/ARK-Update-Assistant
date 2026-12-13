'use strict';
const path = require('node:path'),
  fs = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const L = require('./local'),
  E = require('./engine'),
  net = require('./connection');
const { check } = L;
const { version, diagnostic } = require('./diagnostics');
const network = require('./network');
const { windowsLanguage, resolveLanguage } = require('./language');
function create(profile = require('./profile').profile(), locale = windowsLanguage()) {
  const mode = profile.language();
  const s = {
    languageMode: mode,
    language: resolveLanguage(mode, locale),
    version,
    diagnostic: null,
    phase: 'scan',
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
    refreshRoute();
    log('网络设置已保存 · ' + s.network.label);
  }
  refreshRoute();
  let g, plan, ctx;
  function log(text) {
    s.log.unshift({ at: new Date().toLocaleTimeString('zh-CN', { hour12: false }), text });
    s.log.length = Math.min(s.log.length, 80);
  }
  function phase(p, msg) {
    s.phase = p;
    s.message = msg;
    s.time = Date.now();
    s.speed = 0;
    log(msg);
  }
  function reset() {
    s.diagnostic = null;
    s.done = { download: 0, patch: 0, verify: 0, old: 0 };
    s.depot = null;
    s.paused = false;
    s.qr = null;
    s.authorized = false;
  }
  function scan() {
    reset();
    refreshRoute();
    s.saved = profile.saved();
    s.install = null;
    s.totals = null;
    s.recovery = false;
    g = null;
    plan = null;
    s.steam = L.client();
    g = L.locate();
    if (!g) return phase('missing', '没有找到 Steam 版 ARK，请检查库目录或在 Steam 中完成安装。');
    s.install = {
      build: g.build,
      target: g.target,
      size: g.size,
      volume: g.volume,
      capacity: g.capacity,
      free: g.free,
      depots: g.depots.map((d) => ({ ...d })),
    };
    if (!g.pending) {
      if (g.flags !== 4) return phase('blocked', 'Steam 报告安装状态异常，请先在客户端检查游戏。');
      return phase('current', '已安装版本与本机 Steam 记录一致。');
    }
    plan = E.localPlan(g);
    s.totals = plan.totals;
    for (const d of s.install.depots) {
      const j = plan.jobs.find((x) => x.d.id === d.id);
      if (j) Object.assign(d, { counts: j.counts, files: j.plan.files.length });
    }
    s.totals.old = plan.jobs.reduce(
      (sum, j) => sum + j.plan.files.reduce((n, f) => n + f.oldSize, 0),
      0,
    );
    s.recovery = fs.existsSync(path.join(g.work, 'started.json'));
    s.totals.cached = E.cacheSize(g, plan.jobs);
    if (g.free + s.totals.cached < s.totals.reserve)
      return phase('blocked', '游戏盘剩余空间不足，请释放空间后重新检测。');
    phase(
      'ready',
      s.recovery
        ? '发现上次未完成的写入。核对版本后可继续修复。'
        : '已生成本机更新计划，请退出 Steam 和游戏，再授权下载。',
    );
  }
  async function gate() {
    while (ctx.paused && !ctx.cancel) await delay(250);
    if (ctx.cancel) throw Error('已取消任务，保留已下载的数据块。');
  }
  function counter(type) {
    let t = Date.now(),
      prev = s.done[type];
    return (n, d) => {
      s.done[type] += n;
      if (d) s.depot = d.id;
      const now = Date.now();
      if (now - t >= 1000) {
        s.speed = ((s.done[type] - prev) * 1000) / (now - t);
        t = now;
        prev = s.done[type];
      }
    };
  }
  async function update(remember, method) {
    s.alert = '';
    const { jobs, totals } = plan;
    s.steam = L.client();
    if (s.steam.game || s.steam.steam) {
      phase('ready', '请从系统托盘退出 Steam，并关闭 ARK 后再试。');
      return;
    }
    E.checkIdle(g);
    L.folder(g.work);
    const lock = path.join(g.work, 'instance');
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
    ctx = { cancel: false, paused: false, get language() { return s.language; } };
    try {
      const record = E.buildRecord(g, jobs),
        marker = path.join(g.work, 'started.json');
      const identity = JSON.stringify(jobs.map((j) => [j.d.id, j.d.old, j.d.target]));
      check(
        !s.recovery || fs.readFileSync(marker, 'utf8') === identity,
        '上次计划与当前版本不一致，请用 Steam 修复',
      );
      E.validateSource(g, jobs, s.recovery);
      const route = network.resolveRoute(profile.network());
      s.network.label = route.label;
      log('本次网络 · ' + route.label);
      ctx.network = network.activate(route);
      phase(
        'auth',
        method === 'password'
          ? '请切换到助手控制台登录。'
          : remember && profile.saved()
            ? '正在使用助手保存的授权自动登录。'
            : '等待 Steam Guard 扫码授权。',
      );
      const client = await net.signIn(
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
      phase('metadata', '核对公开版本和每个已安装 DLC 的清单。');
      E.checkRemote(g, jobs, await net.metadata(client, g));
      const fetch = net.downloader(client, { report: log });
      await gate();
      phase('download', '正在下载并校验增量数据。');
      await E.prefetch(g, jobs, fetch, counter('download'), gate);
      await gate();
      s.depot = null;
      if (!s.recovery) {
        phase('old', '在写入之前核对原文件，可能需要几分钟。');
        const next = counter('old');
        await E.verifyOld(g, jobs, async (n) => {
          next(n);
          await gate();
        });
      }
      await gate();
      E.checkIdle(g);
      const space = fs.statfsSync(g.root);
      check(space.bavail * space.bsize >= totals.grow + 2 * 1024 ** 3, '游戏盘空间不足，未开始写入。');
      if (!s.recovery) {
        L.atomic(path.join(g.work, 'appmanifest.backup'), g.text);
        L.atomic(marker, identity);
      }
      phase('patch', '正在原地写入，请勿退出、关机或启动 Steam。');
      const progress = counter('patch');
      for (const job of jobs) {
        E.checkIdle(g);
        await E.writeJob(g, job, fetch, progress, s.recovery);
      }
      phase('verify', '正在逐文件核对新版本哈希，请保持程序运行。');
      await E.verifyNew(g, jobs, counter('verify'));
      phase('commit', '校验通过，正在提交安装记录。请保持程序运行。');
      E.commit(g, jobs, record);
      s.install.build = g.target;
      s.recovery = false;
      s.depot = null;
      phase('finished', '全部变更文件已校验，可重新打开 Steam。');
      try {
        E.cleanup(g, jobs);
        fs.unlinkSync(marker);
      } catch {
        log('安装已完成，部分临时缓存保留在游戏库。');
      }
    } finally {
      s.paused = false;
      s.qr = null;
      s.authorized = false;
      net.logout(ctx);
      ctx.network?.close();
      s.saved = profile.saved();
      ctx = null;
      fs.unlinkSync(lock);
    }
  }
  async function task(fn) {
    s.busy = true;
    try {
      await fn();
    } catch (e) {
      const wasWrite = ['patch', 'verify', 'commit'].includes(s.phase);
      s.diagnostic = diagnostic(s.phase, e);
      const reason = net.friendly(e, s.phase);
      phase('error', reason + (wasWrite ? ' 请勿启动游戏。重新检测并恢复，或使用 Steam 修复。' : ''));
    } finally {
      s.busy = false;
    }
  }
  function action(key) {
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
      log(s.paused ? '暂停派发新下载，等待在途数据块完成。' : '继续下载。');
      return;
    }
    if (key === 'cancel' && ['auth', 'metadata', 'download', 'old'].includes(s.phase) && ctx) {
      ctx.cancel = true;
      ctx.cancelLogin?.();
      return;
    }
    check(!s.busy, '有任务正在运行');
    if (key === 'forget') {
      profile.forget();
      s.saved = profile.saved();
      s.alert = '';
      log('已移除本机保存的助手授权。');
      return;
    }
    if (key === 'scan') {
      phase('scan', '正在检查本机 Steam 库。');
      void task(async () => {
        await delay(50);
        scan();
      });
      return;
    }
    if (
      ['start', 'start-remember', 'start-pw', 'start-pw-save'].includes(key) &&
      s.phase === 'ready' &&
      plan
    ) {
      check(!s.noticeRequired, '请先阅读安全声明');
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
  return { state: s, action, configure };
}
module.exports = { create };
