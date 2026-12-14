'use strict';
require('./quiet');
const SteamUser = require('steam-user');
const { LoginSession, EAuthTokenPlatformType } = require('steam-session');
const QR = require('qrcode');
const { check, APP } = require('./local');
const { codeOf, diagnostic } = require('./diagnostics');
const { passwordLogin } = require('./password');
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
function friendly(e, stage) {
  const m = String(e.message || '');
  const code = codeOf(e);
  const kind=diagnostic(stage,e).code;
  if(kind==='ARK-3002')return 'Steam 登录服务器目录不可用。请先运行网络检测，检查代理或更换可信网络。';
  if(kind==='ARK-3004')return '本次授权不可用，请重新检测';
  if(kind==='ARK-3101')return '数据块下载被拒绝（HTTP 403）。请在 Steam 核对助手登录账号的游戏和地图权限，不要反复重试。';
  if(kind==='ARK-3102')return '未找到支持 HTTPS 的 Steam 内容服务器。请换用可信网络，或使用 Steam 更新。';
  if(kind==='ARK-3103')return 'Steam 下载目录格式异常，无法选择节点。请检查网络或代理。';
  if(kind==='ARK-3104')return '清单下载被拒绝（HTTP 403）。请在 Steam 确认游戏和地图权限。';
  if(code==='TLS')return '无法验证安全连接。请检查系统时间和代理，不要关闭证书验证。';
  if(e.directory && code==='HTTP 403')return 'Steam 服务器目录请求被拒绝。请运行网络检测并检查代理。';
  if (/Proxy CONNECT|establish tunnel|proxy authentication|HTTP error 407/i.test(m))
    return '代理连接失败，请检查网络设置和代理服务。';
  if (code === 'HTTP 304')
    return '服务器提示缓存仍有效，但没有返回本次需要的数据。请重新检测，若再次出现请反馈。';
  if (code === 'HTTP 429' || /RateLimit/i.test(m)) return '请求过于频繁，请稍后再试。';
  if (code === 'HTTP 403' || code === 'HTTP 401' || /AccessDenied|NoSubscription|AccountLocked/i.test(m))
    return 'Steam 未批准登录或内容请求。请在官方客户端核对安全提示与游戏权限，勿反复登录。';
  if (stage === 'auth' && e.eresult === 5) return '账号或密码未通过验证，请核对后再试。';
  if (stage === 'auth' && [65, 71, 88].includes(e.eresult)) return '验证码无效或已过期，请重新验证。';
  if (/timeout|timed out|socket|ECONN|ENET|ENOTFOUND|EAI_AGAIN/i.test(m))
    return 'Steam 连接中断。检查网络后重新检测，已校验的下载会保留。';
  if (
    stage === 'auth' &&
    !/^(?:检测到 Node 调试跟踪。请关闭调试后重新启动助手。|已取消授权|请双击助手程序，使用本机交互式控制台登录。|账号名不能为空|密码不能为空|验证码不能为空|请在官方 Steam 客户端检查验证方式。|本次授权不可用，请重新检测|登录初始化或续期失败，请稍后重新检测。)$/.test(
      m,
    )
  )
    return '登录未完成，请检查网络和 Steam 安全提示。';
  if (/ENOSPC/.test(m)) return '游戏盘空间不足。请释放空间后重试。';
  if (/EPERM|EACCES|EBUSY/.test(m))
    return '文件正在使用或没有写入权限，请退出游戏及 Steam 并检查文件夹权限。';
  if (/[\u4e00-\u9fff]/.test(m) && !m.includes('\\') && !m.includes('http')) return m.slice(0, 150);
  return '操作未完成，请检查本地清单与网络，必要时用 Steam 验证文件。';
}
async function scanCode(ctx, display) {
  const session = (ctx.session = new LoginSession(EAuthTokenPlatformType.SteamClient, {
    agent: ctx.network?.agent,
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
    session.refreshToken = session.accessToken = null;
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
  } catch {} finally {
    // The log-off message carries no credentials. Drop the library's retained
    // grant even while its socket is still waiting for the disconnect event.
    if (client?._logOnDetails) delete client._logOnDetails.access_token;
  }
}
// steam-user 5.3.0 emits loggedOn before awaiting renewal. Its event dispatcher
// does not await the response handler. Finish that step before starting a patch
// and translate a rejected renewal into a normal login error.
class UpdateClient extends SteamUser {
  async getContentServers(app) {
    const servers=await require('./steam-directory').directory(this,app,()=>super.getContentServers(app));
    return {servers};
  }
  _getProxyAgent() {
    return this.routeAgent || super._getProxyAgent();
  }
  async _handleLogOnResponse(body) {
    try {
      await super._handleLogOnResponse(body);
      if (body.eresult === 1 && this.steamID) this.emit('readyForUpdate');
    } catch {
      this.emit('error', Error('登录初始化或续期失败，请稍后重新检测。'));
    }
  }
}
async function signIn(ctx, display, { profile, remember, report, method = 'qr' }, deps = {}) {
  check(!require('./quiet').unsafeTrace, '检测到 Node 调试跟踪。请关闭调试后重新启动助手。');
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
    client.routeAgent = ctx.network?.agent;
    let latest = value,
      accepted = false;
    if (remember)
      client.on('refreshToken', (next) => {
        if (ctx.client !== client || ctx.cancel) return;
        if (accepted) persist(next);
        else latest = next;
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
      latest = value = null;
      ctx.cancelLogin = null;
    }
  }
  if (method === 'qr' && remember && profile.saved()) {
    let previous;
    try {
      previous = profile.load();
    } catch {}
    if (usable(previous)) {
      try {
        const attempt = connect(previous, true);
        previous = null;
        return await attempt;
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
  let value =
    method === 'password'
      ? await (deps.password || passwordLogin)(ctx, report)
      : await scan(ctx, display);
  cancelled();
  check(usable(value), '本次授权不可用，请重新检测');
  try { return connect(value, false); } finally { value = null; }
}
async function metadata(client, g) {
  const ids = [...new Set([APP, ...g.depots.map((d) => d.owner)])];
  const { apps } = await timed(client.getProductInfo(ids, [], true), 45000);
  return apps;
}
async function checkedMetadata(client,g,jobs,gate,query=module.exports.metadata){
  const {checkRemote}=require('./engine');
  for(let attempt=0;attempt<2;attempt++){
    await gate();
    try{
      const apps=await query(client,g);
      await gate();
      checkRemote(g,jobs,apps);
      return apps;
    }catch(e){
      if(attempt||!(e.code==='ARK-3201'||retryable(e)))throw e;
      await delay(750);
    }
  }
}
async function discover(user, d) {
  const { servers } = await user.getContentServers(d.owner);
  const available = servers.filter(
    (s) =>
      ['mandatory', 'optional'].includes(s.https_support) &&
      /^[a-z0-9.-]+$/i.test(s.Host) &&
      (!s.vhost || /^[a-z0-9.-]+$/i.test(s.vhost)),
  );
  check(available.length, '未找到支持 HTTPS 的 Steam 内容服务器','ARK-3102');
  const unique = new Map();
  for (const s of available) {
    const key = (s.Host + '|' + (s.vhost || s.Host)).toLowerCase();
    if (!unique.has(key))
      unique.set(key, { server: { ...s, https_support: 'mandatory' }, ready: false });
  }
  return { nodes: [...unique.values()], cursor: 0 };
}

// The library skips the signature section. Compare the complete normalized
// target against a fresh Steam-authorized HTTPS response, never a local fallback.
async function verifyManifests(client, jobs, gate = async () => {}) {
  const Content = require('steam-user/components/content_manifest.js');
  const { normalize, fingerprint } = require('./plan');
  for (const { d, targetHash } of jobs) {
    await gate();
    const { nodes } = await timed(discover(client, d), 45000);
    let raw;
    for (const {server} of nodes.slice(0, 3)) {
      const facade = {
        getContentServers: async () => ({ servers: [server] }),
        getManifestRequestCode: (...args) => client.getManifestRequestCode(...args),
        getCDNAuthToken: (...args) => client.getCDNAuthToken(...args),
        emit() {}, // The upstream debug event includes an authorized URL.
      };
      const load = () => timed(client.getRawManifest.call(facade, d.owner, d.id, d.target, 'public'), 90000);
      try {
        try { raw = await load(); }
        catch (e) {
          if (codeOf(e) !== 'HTTP 403' || server.usetokenauth) throw e;
          server.usetokenauth = 1;
          raw = await load();
        }
        break;
      } catch (e) {
        if(codeOf(e)==='HTTP 403')throw Object.assign(Error('Manifest HTTP 403'),{code:'ARK-3104'});
        if (!retryable(e) || server === nodes[Math.min(2, nodes.length - 1)].server) throw e;
        await gate();
      }
    }
    const mismatch = 'Steam 在线目标清单与本机内容不一致，已停止。请刷新下载或验证游戏。';
    check(Buffer.isBuffer(raw?.manifest) && raw.manifest.length <= 128 * 1024 ** 2, mismatch,'ARK-3205');
    let m;
    try { m=Content.parse(raw.manifest); } catch { check(false,mismatch,'ARK-3205'); }
    check(Number(m.depot_id) === d.id && String(m.gid_manifest) === d.target, mismatch,'ARK-3205');
    if (m.filenames_encrypted) {
      const { key } = await timed(client.getDepotDecryptionKey(d.owner, d.id), 45000);
      Content.decryptFilenames(m, key);
    }
    let remoteHash;
    try { remoteHash=fingerprint(normalize(m)); } catch { check(false,mismatch,'ARK-3205'); }
    check(remoteHash === targetHash, mismatch,'ARK-3205');
  }
}
function downloader(user, { report = () => {}, wait = delay } = {}) {
  const pools = new Map();
  async function load(node, d, hash) {
    const get = async () =>
      (await timed(user.downloadChunk(d.owner, d.id, hash, { ...node.server }), 45000)).chunk;
    try {
      return await get();
    } catch (e) {
      if (codeOf(e) !== 'HTTP 403' || node.server.usetokenauth) throw e;
      node.server.usetokenauth = 1;
      return get();
    }
  }
  return async function fetchChunk(d, hash) {
    const id = d.owner + ':' + d.id;
    if (!pools.has(id)) pools.set(id, discover(user, d));
    const pool = await pools.get(id);
    for (let attempt = 1; attempt <= 5; attempt++) {
      if (pool.failure) throw pool.failure;
      const generation = pool.cursor;
      const node = pool.nodes[generation % pool.nodes.length];
      try {
        // Probe with one real chunk. Other workers wait but fetch their own hashes.
        if (!node.ready) {
          if (!node.probe) {
            node.probe = load(node, d, hash);
            try {
              const chunk = await node.probe;
              node.ready = true;
              return chunk;
            } finally {
              node.probe = null;
            }
          }
          await node.probe;
        }
        if (pool.failure) throw pool.failure;
        return await load(node, d, hash);
      } catch (e) {
        if (!retryable(e) || attempt === 5) {
          pool.failure = e;
          throw e;
        }
        if (pool.cursor === generation) {
          pool.cursor++;
          report(
            '内容库 ' +
              d.id +
              ' · ' +
              (pool.nodes.length === 1
                ? '节点暂时不可用，稍后重试'
                : '切换下载节点 ' + ((pool.cursor % pool.nodes.length) + 1) + ' / ' + pool.nodes.length),
          );
        }
        await wait(900 * attempt);
      }
    }
  };
}
function retryable(e) {
  if (/Proxy CONNECT|establish tunnel|proxy authentication/i.test(e.message)) return false;
  return /^(HTTP 5\d\d|HTTP 408|TIMEOUT|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNRESET|ECONNREFUSED)$/.test(
    codeOf(e),
  ) || /socket hang up|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT/i.test(e.message);
}
module.exports = { checkedMetadata, verifyManifests, friendly, signIn, logout, metadata, downloader };
