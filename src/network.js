'use strict';
const https = require('node:https');
const { execFileSync } = require('node:child_process');
const { check, system } = require('./local');
const invalid = '代理地址无效。请使用 HTTP 或 HTTPS 地址，不含账号、密码、路径或参数。';
function endpoint(raw) {
  check(
    typeof raw === 'string' && raw.length > 0 && raw.length <= 300 && !/[\s\\@?#]/.test(raw),
    invalid,
  );
  let url;
  try {
    url = new URL(raw.includes('://') ? raw : 'http://' + raw);
  } catch {
    throw Error(invalid);
  }
  check(
    ['http:', 'https:'].includes(url.protocol) &&
      url.hostname &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      url.port !== '0',
    invalid,
  );
  return url.origin;
}
function normalize(value) {
  check(['system', 'direct', 'manual'].includes(value?.mode), '请选择有效的网络模式。');
  check(value.parallel===undefined || (Number.isSafeInteger(value.parallel) && value.parallel>=0), '请选择有效的下载并发数。');
  check(value.slowSwitch===undefined || typeof value.slowSwitch==='boolean','请选择有效的节点切换设置。');
  check(value.directChunks===undefined || typeof value.directChunks==='boolean','请选择有效的下载线路。');
  return { ...(value.mode!=='direct' && value.directChunks ? {directChunks:true} : {}),
    ...(value.parallel ? {parallel:value.parallel} : {}),
    ...(value.slowSwitch===false ? {slowSwitch:false} : {}),
    mode: value.mode, address: value.mode === 'manual' ? endpoint(value.address?.trim()) : '',
    ...(value.mode==='direct' && value.httpChunks===true ? {httpChunks:true} : {}) };
}
function windows() {
  const raw = execFileSync(
    system('reg'),
    ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
    { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const get = (key) =>
    raw.match(new RegExp('^\\s*' + key + '\\s+REG_\\w+\\s+(.+)$', 'im'))?.[1]?.trim() || '';
  return {
    enabled: Number(get('ProxyEnable')) === 1,
    server: get('ProxyServer'),
    bypass: get('ProxyOverride'),
    pac: !!get('AutoConfigURL'),
  };
}
function resolveRoute(config, read = windows, env = process.env) {
  const settings=normalize(config);
  const route=resolveBase(settings,read,env);
  if(settings.directChunks && (route.proxy || route.pac))route.directChunks=true;
  return route;
}
function resolveBase({mode,address},read,env) {
  if (mode === 'manual') return { proxy: address, label: '手动代理' };
  if (mode === 'direct') return { label: '直连' };
  const win = read();
  if (win.pac) return { pac: true, label: '系统 · 自动配置脚本' };
  if (win.enabled) {
    check(win.server, '系统代理地址为空，请检查 Windows 网络设置。');
    const perProtocol = win.server.includes('=');
    const value = perProtocol
      ? win.server.match(/(?:^|;)\s*https\s*=\s*([^;]+)/i)?.[1].trim()
      : win.server;
    if (!value) return { label: '系统 · HTTPS 直连' };
    return { proxy: endpoint(value), bypass: win.bypass || '', label: '系统 · Windows 代理' };
  }
  const fallback = env.https_proxy || env.HTTPS_PROXY || env.http_proxy || env.HTTP_PROXY;
  if (fallback)
    return {
      proxy: endpoint(fallback),
      noProxy: env.no_proxy || env.NO_PROXY || '',
      label: '系统 · 环境变量代理',
    };
  return { label: '系统 · 直连' };
}
function bypassed(host, port, list) {
  return list.split(';').some((item) => {
    const rule = item.trim().toLowerCase();
    if (rule === '<local>') return !host.includes('.') && !host.includes(':');
    const re = rule
      .replace(/[.+^$(){}|[\]\\]/g, '\\$&')
      .replaceAll('*', '.*')
      .replaceAll('?', '.');
    return !!rule && new RegExp('^' + re + '$', 'i').test(rule.includes(':') ? host + ':' + port : host);
  });
}
// Windows handles a user-configured PAC. No PAC code or proxy credentials are accepted by the UI.
function pacFor(host, port) {
  check(/^[a-z0-9.-]+$/i.test(host) && /^\d+$/.test(String(port)), '无法解析网络目标。');
  const ps = system('WindowsPowerShell\\v1.0\\powershell');
  const script =
    "$ErrorActionPreference='Stop';$dest=[Uri]('https://" +
    host +
    ':' +
    port +
    "/');$p=[Net.WebRequest]::GetSystemWebProxy();if($p.IsBypassed($dest)){'DIRECT'}else{$p.GetProxy($dest).AbsoluteUri}";
  try {
    const value = execFileSync(ps, ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 9000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return value === 'DIRECT' ? '' : endpoint(value);
  } catch {
    throw Error('Windows 自动代理解析失败，请检查网络设置。');
  }
}
function describe(config) {
  try {
    return resolveRoute(config).label;
  } catch {
    return '代理不可用，请检查网络设置';
  }
}
function activate(route, pac = pacFor, useGlobal = true) {
  const previous = https.globalAgent;
  const destinations = new Map(),
    agents = new Map();
  function select(host, port, direct) {
    const key = (direct?'chunk:':'default:') + host + ':' + port;
    if (destinations.has(key)) return destinations.get(key);
    const proxy = direct ? undefined : route.pac
      ? pac(host, port)
      : route.bypass && bypassed(host, port, route.bypass)
        ? ''
        : route.proxy;
    if (!agents.has(proxy)) {
      const proxyEnv = proxy ? { HTTPS_PROXY: proxy, NO_PROXY: route.noProxy || '' } : {};
      agents.set(proxy, new https.Agent({ keepAlive: true, proxyEnv, timeout: 30000 }));
    }
    const instance = agents.get(proxy);
    destinations.set(key, instance);
    return instance;
  }
  // ClientRequest decides whether to send Connection: close before dispatch.
  // Both the dispatcher and the destination pool must advertise keep-alive.
  const agent = new https.Agent({keepAlive:true});
  let done = false;
  agent.addRequest = (req, opts) => {
    try {
      check(!done, '更新网络会话已关闭。');
      // Only a Steam chunk GET may opt out of the selected proxy. Keep the
      // login, key, authorization and manifest routes on the configured agent.
      const direct=route.directChunks && req.method==='GET' &&
        /^\/depot\/\d+\/chunk\/[a-f0-9]{40}(?:\?|$)/i.test(req.path);
      const selected = select(opts.hostname || opts.host, opts.port || 443,direct);
      req.agent = selected;
      selected.addRequest(req, opts);
    } catch (e) {
      process.nextTick(() => req.destroy(e));
    }
  };
  // steam-user's CDN path calls https.request without an explicit agent.
  // One update at a time runs in this standalone process. Restore on every exit.
  if (useGlobal) https.globalAgent = agent;
  return {
    agent,
    close() {
      if (https.globalAgent === agent) https.globalAgent = previous;
      done = true;
      for (const item of agents.values()) item.destroy();
      agent.destroy();
    },
  };
}
module.exports = { normalize, resolveRoute, activate, describe, bypassed };
