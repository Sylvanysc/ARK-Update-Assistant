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
async function scanCode(ctx, display) {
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
    return session.refreshToken;
  } finally {
    display(null);
    session.cancelLoginAttempt();
    ctx.session = null;
    ctx.cancelLogin = null;
  }
}
// Sanity check before passing a grant to steam-user's asynchronous logOn.
// Steam itself validates the credential. No claims go to the dashboard.
function usable(value) {
  try {
    if (typeof value !== 'string' || value.length > 16384 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value))
      return false;
    const claims = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString());
    return (
      claims.iss === 'steam' &&
      Array.isArray(claims.aud) &&
      claims.aud.includes('client') &&
      /^\d{17}$/.test(claims.sub) &&
      Number.isSafeInteger(claims.exp) &&
      claims.exp > Date.now() / 1000
    );
  } catch {
    return false;
  }
}
function logout(ctx) {
  const client = ctx.client;
  ctx.client = null;
  try {
    client?.logOff();
  } catch {}
}
// steam-user 5.3.0 emits loggedOn before awaiting renewal. Its event dispatcher
// does not await the response handler. Finish that step before starting a patch
// and translate a rejected renewal into a normal login error.
class UpdateClient extends SteamUser {
  async _handleLogOnResponse(body) {
    try {
      await super._handleLogOnResponse(body);
      if (body.eresult === 1 && this.steamID) this.emit('readyForUpdate');
    } catch {
      this.emit('error', Error('登录初始化或续期失败，请稍后重新检测。'));
    }
  }
}
async function signIn(ctx, display, { profile, remember, report }, deps = {}) {
  const make = deps.make || ((options) => new UpdateClient(options));
  const scan = deps.scan || scanCode;
  const cancelled = () => {
    if (ctx.cancel) throw Error('已取消授权');
  };
  const persist = (value) => {
    try {
      check(usable(value), '授权无效');
      profile.save(value);
      report('已使用 Windows 当前用户加密保存助手授权。');
    } catch {
      report('无法加密保存新授权。本次仍可继续，下次可能需要扫码。', true);
    }
  };
  async function connect(value, existing) {
    cancelled();
    const client = (ctx.client = make({
      dataDirectory: null,
      enablePicsCache: false,
      autoRelogin: false,
      webCompatibilityMode: true,
      renewRefreshTokens: remember && existing,
    }));
    let latest = value,
      accepted = false;
    if (remember)
      client.on('refreshToken', (next) => {
        if (ctx.client !== client || ctx.cancel) return;
        latest = next;
        if (accepted) persist(next);
      });
    try {
      await timed(
        new Promise((resolve, reject) => {
          ctx.cancelLogin = () => reject(Error('已取消授权'));
          client.once('readyForUpdate', resolve);
          client.on('error', reject);
          client.once('steamGuard', () =>
            reject(Object.assign(Error('需要重新扫码授权'), { reauth: true })),
          );
          client.logOn({ refreshToken: value });
        }),
        45000,
      );
      cancelled();
      accepted = true;
      if (remember && (!existing || latest !== value)) persist(latest);
      return client;
    } catch (e) {
      logout(ctx);
      throw e;
    } finally {
      ctx.cancelLogin = null;
    }
  }
  if (remember && profile.saved()) {
    let previous;
    try {
      previous = profile.load();
    } catch {}
    if (usable(previous)) {
      try {
        return await connect(previous, true);
      } catch (e) {
        cancelled();
        // Only explicit credential failures warrant a QR fallback.
        if (!e.reauth && ![5, 26, 27, 121, 126].includes(e.eresult)) throw e;
      }
    }
    try {
      profile.forget();
    } catch {
      report('无法清除旧授权，请检查本机目录权限。', true);
    }
    report('已保存的授权无法使用，请重新扫码。');
  }
  cancelled();
  const value = await scan(ctx, display);
  cancelled();
  check(usable(value), '本次授权不可用，请重新检测');
  return connect(value, false);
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
module.exports = { friendly, signIn, logout, metadata, downloader };
