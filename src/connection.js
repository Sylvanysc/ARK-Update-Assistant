'use strict';
const SteamUser = require('steam-user');
const { LoginSession, EAuthTokenPlatformType } = require('steam-session');
const QR = require('qrcode');
const { check, APP } = require('./local');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function timed(task, ms) {
  let timeout;
  return Promise.race([
    task,
    new Promise((_, reject) => {
      timeout = setTimeout(() => reject(Error('timeout')), ms);
    }),
  ]).finally(() => clearTimeout(timeout));
}
function friendly(e) {
  const m = String(e.message || '');
  if (/403|401|AccessDenied|NoSubscription|RateLimit|AccountLocked|FileNotFound/i.test(m))
    return 'Steam 未批准登录或内容请求。请在官方客户端核对安全提示与拥有权限，勿重复扫码。';
  if (/timeout|timed out|socket|ECONN|ENET|ENOTFOUND|EAI_AGAIN/i.test(m))
    return 'Steam 连接中断。检查网络后重新检测，已校验的下载会保留。';
  if (/ENOSPC/.test(m)) return '游戏盘空间不足。请释放空间后重试。';
  if (/EPERM|EACCES|EBUSY/.test(m))
    return '文件正在使用或没有写入权限，请退出游戏及 Steam 并检查文件夹权限。';
  if (/[\u4e00-\u9fff]/.test(m) && !m.includes('\\') && !m.includes('http')) return m.slice(0, 150);
  return '操作未完成，请检查本地清单与网络，必要时用 Steam 验证文件。';
}
async function signIn(ctx, display) {
  const session = (ctx.session = new LoginSession(EAuthTokenPlatformType.SteamClient, {
    machineFriendlyName: 'ARK Update Assistant',
  }));
  session.loginTimeout = 3 * 60 * 1000;
  const wait = new Promise((resolve, reject) => {
    session.once('authenticated', resolve);
    session.on('error', reject);
    session.once('timeout', () => reject(Error('timeout')));
    ctx.cancelLogin = () => reject(Error('已取消授权'));
  });
  wait.catch(() => {});
  try {
    const { qrChallengeUrl } = await timed(session.startWithQR(), 30000);
    if (ctx.cancel) throw Error('已取消授权');
    display(await QR.toDataURL(qrChallengeUrl, { margin: 3, width: 300 }));
    await wait;
    if (ctx.cancel) throw Error('已取消授权');
    display(null);
    const client = (ctx.client = new SteamUser({
      dataDirectory: null,
      enablePicsCache: false,
      autoRelogin: false,
      webCompatibilityMode: true,
    }));
    await timed(
      new Promise((resolve, reject) => {
        client.once('loggedOn', resolve);
        client.on('error', reject);
        client.logOn({ refreshToken: session.refreshToken });
      }),
      45000,
    );
    return client;
  } finally {
    display(null);
    session.cancelLoginAttempt();
    ctx.session = null;
    ctx.cancelLogin = null;
  }
}
async function metadata(client, g) {
  const ids = [...new Set([APP, ...g.depots.map((d) => d.owner)])];
  const { apps } = await timed(client.getProductInfo(ids, [], true), 45000);
  return apps;
}
function downloader(user) {
  const lists = new Map(),
    authorized = new Set();
  return async (d, hash) => {
    if (!lists.has(d.owner)) lists.set(d.owner, user.getContentServers(d.owner));
    const { servers } = await lists.get(d.owner);
    const available = servers.filter(
      (s) =>
        ['mandatory', 'optional'].includes(s.https_support) &&
        /^[a-z0-9.-]+$/i.test(s.Host) &&
        (!s.vhost || /^[a-z0-9.-]+$/i.test(s.vhost)),
    );
    check(available.length, '未找到支持 HTTPS 的 Steam 内容服务器');
    for (let n = 0; n < 3; n++) {
      const s = { ...available[n % available.length], https_support: 'mandatory' };
      const key = d.id + '@' + (s.vhost || s.Host);
      if (authorized.has(key)) s.usetokenauth = 1;
      const get = async () => (await timed(user.downloadChunk(d.owner, d.id, hash, s), 45000)).chunk;
      try {
        return await get();
      } catch (e) {
        if (/HTTP error 403/.test(e.message) && !s.usetokenauth) {
          s.usetokenauth = 1;
          const data = await get();
          authorized.add(key);
          return data;
        }
        if (n === 2 || !/timeout|timed out|ECONN|HTTP error 5\d\d/i.test(e.message)) throw e;
        await delay(1500 * (n + 1));
      }
    }
  };
}
module.exports = { friendly, signIn, metadata, downloader };
