'use strict';
require('./quiet');
const SteamUser = require('steam-user');
const { LoginSession, EAuthTokenPlatformType } = require('steam-session');
const QR = require('qrcode');
const { check, APP, sha } = require('./local');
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
  if(code==='NET_ACCESS')return '系统拒绝了网络连接。请检查防火墙或加速器规则，或换用可信网络。';
  if(stage==='auth' && ['TIMEOUT','ETIMEDOUT'].includes(code)){
    if(e.loginStep==='confirm')return '等待手机确认超时。请检查手机网络，重新获取二维码并在 Steam 令牌中确认。';
    if(e.loginStep==='session')return '连接 Steam 登录服务器超时。请运行网络检测，或登录桌面 Steam 后切回客户端下载。';
    if(e.loginStep==='password')return '账号登录超时。请检查 Steam 令牌或邮箱提示，或切回 Steam 客户端下载。';
    return '请求 Steam 登录二维码超时。请运行网络检测，或登录桌面 Steam 后切回客户端下载。';
  }
  if(kind==='ARK-3002')return 'Steam 登录服务器目录不可用。请先运行网络检测，检查代理或更换可信网络。';
  if(kind==='ARK-3004')return '本次授权不可用，请重新检测';
  if(kind==='ARK-3101')return '数据块下载被拒绝（HTTP 403）。请在 Steam 核对助手登录账号的游戏和地图权限，不要反复重试。';
  if(kind==='ARK-3102')return '未找到支持 HTTPS 的 Steam 内容服务器。请换用可信网络，或使用 Steam 更新。';
  if(kind==='ARK-3103')return 'Steam 下载目录格式异常，无法选择节点。请检查网络或代理。';
  if(kind==='ARK-3105')return 'Steam 内容库密钥请求失败。请检查网络与账号的游戏和 DLC 权限，稍后重新检测。';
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
    // A late start response can re-enable polling after cancellation.
    const start=session.startWithQR().then(result=>{
      if(ctx.session!==session || ctx.cancel) {
        session.cancelLoginAttempt();
        throw Error('已取消授权');
      }
      return result;
    });
    const { qrChallengeUrl } = await timed(Promise.race([start,wait]), 30000);
    if (ctx.cancel) throw Error('已取消授权');
    const image=await QR.toDataURL(qrChallengeUrl, { margin: 3, width: 300 });
    if(ctx.cancel)throw Error('已取消授权');
    display(image);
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
    client?.clearDepotKeys?.();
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
  // steam-user normally looks up keys in its file store on every chunk.
  // Keep that store disabled. Each authenticated client owns its own map.
  #depotKeys = new Map();

  constructor(options) {
    super(options);
    this.once('disconnected',()=>this.clearDepotKeys());
  }

  clearDepotKeys() {
    const cache=this.#depotKeys;
    this.#depotKeys=null;
    if (!cache) return;
    for (const item of cache.values()) item.key?.fill(0);
    cache.clear();
  }

  getDepotDecryptionKey(appID,depotID,callback) {
    const result=this.#readDepotKey(Number(appID),Number(depotID));
    if (typeof callback==='function') result.then(({key})=>callback(null,key),err=>callback(err));
    return result;
  }

  async #readDepotKey(app,depot) {
    const cache=this.#depotKeys;
    const active=()=>cache && this.#depotKeys===cache && !this.cancelled?.();
    const failure=()=>Object.assign(Error('Steam depot key unavailable'),{code:'ARK-3105'});
    if (!active() || ![app,depot].every(id=>Number.isSafeInteger(id) && id>0)) throw failure();
    const id=app+':'+depot;
    let entry=cache.get(id);
    if (!entry) {
      entry={};
      cache.set(id,entry);
      // Cache the in-flight promise before any worker can ask for the same
      // depot. A retry belongs to this promise, never to each CDN worker.
      entry.pending=Promise.resolve().then(async()=>{
        for(let attempt=0;attempt<2;attempt++){
          if(!active()) throw failure();
          let response;
          try {
            response=await super.getDepotDecryptionKey(app,depot);
          } catch(err) {
            if(attempt===0 && active() && !err.eresult && retryable(err)){
              await delay(500);
              continue;
            }
            throw failure();
          }
          if(!active() || !Buffer.isBuffer(response?.key) || response.key.length!==32) throw failure();
          entry.key=Buffer.from(response.key);
          return;
        }
      }).catch(err=>{
        if(cache.get(id)===entry) cache.delete(id);
        throw err;
      });
    }
    await entry.pending;
    if(!active()) throw failure();
    // Consumers may hold a key through asynchronous decryption. Do not hand
    // out the cache's buffer, which is zeroed on disconnect.
    return {key:Buffer.from(entry.key)};
  }

  async getContentServers(app) {
    const servers=await require('./steam-directory').directory(this,app,()=>super.getContentServers(app));
    return {servers};
  }
  alternateServers(app,used) {
    return require('./steam-directory').alternate(this,app,used);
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
    client.directoryReport = ctx.directoryReport;
    client.cancelled = () => ctx.cancel;
    client.httpChunks = ctx.httpChunks===true;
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
      e.loginStep='session';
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
  let value;
  if (method==='password') {
    try { value=await (deps.password || passwordLogin)(ctx,report); }
    catch(e){e.loginStep='password';throw e;}
  } else {
    // Only a transient failure before a QR was displayed can be retried.
    // Never repeat a password submission, Guard prompt or saved session.
    let shown=false;
    for(let attempt=0;attempt<2;attempt++){
      try {
        value=await scan(ctx,url=>{if(url)shown=true;display(url);});
        break;
      } catch(e) {
        cancelled();
        e.loginStep=shown?'confirm':'qr';
        if(shown || attempt || !['TIMEOUT','ETIMEDOUT','ECONNRESET','EAI_AGAIN'].includes(codeOf(e)))throw e;
        report('二维码请求暂时中断，正在重新连接一次。');
        await (deps.wait || delay)(1000);
        cancelled();
      }
    }
  }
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
  return readMetadata(client,g,gate,query,apps=>require('./engine').checkRemote(g,jobs,apps));
}
async function readMetadata(client,g,gate,query,validate){
  for(let attempt=0;attempt<2;attempt++){
    await gate();
    try{
      const apps=await query(client,g);
      await gate();
      validate(apps);
      return apps;
    }catch(e){
      if(attempt||!(e.code==='ARK-3201'||retryable(e)))throw e;
      await delay(750);
    }
  }
}
async function discover(user, d) {
  const { servers } = await user.getContentServers(d.owner);
  return poolOf(servers);
}
function poolOf(servers) {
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

// Keep local candidates if the optional directory times out. Do not treat
// an authorization failure, rate limit or certificate error as a timeout.
async function alternates(client,d,nodes) {
  if (!client.alternateServers) return [];
  try {
    const rows=await client.alternateServers(d.owner,nodes.map(n=>n.server));
    if (!rows.length) return [];
    const key=({server:s})=>(s.Host+'|'+(s.vhost || s.Host)).toLowerCase();
    const known=new Set(nodes.map(key));
    return poolOf(rows).nodes.filter(n=>!known.has(key(n)));
  } catch (error) {
    if (retryable(error) || error.code==='ARK-3102') return [];
    throw error;
  }
}

// The library skips the signature section. Compare the complete normalized
// target against a fresh Steam-authorized HTTPS response, never a local fallback.
async function verifyManifests(client, jobs, gate = async () => {}) {
  for (const {d, targetHash} of jobs) {
    const {hash}=await fetchManifest(client,d,gate);
    check(hash === targetHash, mismatch,'ARK-3205');
  }
}
const mismatch = 'Steam 在线目标清单与本机内容不一致，已停止。请刷新下载或验证游戏。';
async function fetchManifest(client,d,gate){
  const Content = require('steam-user/components/content_manifest.js');
  const {normalize,fingerprint}=require('./plan');
  await gate();
  const { nodes } = await timed(discover(client, d), 45000);
  let raw;
  const candidates=nodes.slice(0,3);
  const started=Date.now();
  let expanded=false,missingOnce=false;
  for (const {server} of candidates) {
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
      if (!retryable(e)) {
        if(missingOnce || !['HTTP 404','HTTP 410'].includes(codeOf(e)))throw e;
        missingOnce=true;
      }
      await gate();
      if (Date.now()-started >= 180000) throw e;
      if (server===candidates.at(-1).server) {
        if (expanded) throw e;
        expanded=true;
        const extra=await alternates(client,d,nodes);
        await gate();
        const rest = [...extra.slice(0,5), ...nodes.slice(3,16), ...extra.slice(5,16)];
        if (!rest.length) throw e;
        candidates.push(...rest.slice(0,16-candidates.length));
      }
    }
  }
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
  await gate();
  return {manifest:m,hash:remoteHash};
}
function downloader(user, { report = () => {}, wait = delay, slowSwitch = true,
  now = () => performance.now(), paused = () => false, pauseEpoch = () => 0 } = {}) {
  const pools = new Map();
  async function load(node, d, hash) {
    const get = async () =>
      (await timed(user.downloadChunk(d.owner, d.id, hash, { ...node.server }), 20000)).chunk;
    try {
      return await get();
    } catch (e) {
      if (codeOf(e) !== 'HTTP 403' || node.server.usetokenauth) throw e;
      node.server.usetokenauth = 1;
      return get();
    }
  }
  async function backup(pool,d,hash,length,error) {
    if(pool.failure)throw pool.failure;
    const rows=require('./steam-directory').httpCandidates(user,d.owner);
    if(!rows.length || !length || user.cancelled?.())throw error;
    if(!pool.http)report('HTTPS 节点不可用，正在尝试免令牌的 HTTP 加密数据块。');
    pool.http=true;
    pool.reason=error;
    try{
      const {key}=await timed(user.getDepotDecryptionKey(d.owner,d.id),45000);
      if(user.cancelled?.())throw error;
      if(pool.failure)throw pool.failure;
      return await require('./chunk-http').chunk(rows[0],d.id,hash,length,key);
    }catch(e){
      pool.failure=e;
      throw e;
    }
  }
  // Spread concurrent work gradually across verified HTTPS candidates.
  // Give cold nodes just one real chunk. Weight warm nodes by recent bytes/ms
  // and outstanding requests, so a slow server can't own the whole queue.
  function choose(pool,primary) {
    const busy=pool.busy||0;
    if (!slowSwitch || busy<2 || pool.testing || pool.nodes.length<2) return primary;
    const width=Math.min(pool.nodes.length,Math.ceil(Math.sqrt(busy+1)));
    let best=primary, score=(primary.rate||1)/((primary.busy||0)+1);
    for(let i=1;i<width;i++){
      const other=pool.nodes[(pool.cursor+i)%pool.nodes.length];
      if(other.probe || other.retryAt>now()) continue;
      if(!other.rate){
        if(!other.busy) return other;
        continue;
      }
      const next=other.rate/((other.busy||0)+1);
      if(next>score){score=next;best=other;}
    }
    return best;
  }
  async function transfer(pool,node,d,hash,bytes,epoch) {
    node.busy=(node.busy||0)+1;
    pool.busy=(pool.busy||0)+1;
    const start=now();
    try {
      let buf;
      try { buf=await load(node,d,hash); }
      catch(e) {
        // steam-user checks the decrypted payload. Repair this hash once,
        // without poisoning other transfers or changing the HTTP fallback.
        if(e.message!=='Checksum mismatch' || pool.failure || user.cancelled?.())throw e;
        const other=pool.nodes.find(n=>n!==node && !(n.retryAt>now()) && !n.probe);
        report('数据块校验失败，正在重新下载该块。');
        return await load(other||node,d,hash);
      }
      if(pool.failure) throw pool.failure;
      if(bytes && epoch===pauseEpoch() && !paused()) {
        const rate=bytes/Math.max(1,now()-start);
        node.rate=node.rate ? node.rate*0.75+rate*0.25 : rate;
      }
      return buf;
    } finally { node.busy--;pool.busy--; }
  }
  // Measure aggregate compressed throughput, and keep per-request time for
  // comparison with a challenger. A trial consumes one *needed* chunk.
  function observe(pool,node,generation,start,bytes) {
    if (!slowSwitch || !bytes || pool.cursor!==generation || pool.testing || paused()) return;
    const at=now();
    if (at < (pool.nextTest||0)) return;
    if (!pool.stats || pool.stats.node!==node || start-pool.stats.last>5000)
      pool.stats={node,start,last:at,bytes:0,ms:0,n:0};
    const s=pool.stats;
    s.bytes+=bytes;
    s.ms+=Math.max(1,at-start);
    s.n++;s.last=at;
    const elapsed=at-s.start;
    if (elapsed>=12000 && s.n>=4) {
      // Also compare when a high-throughput connection loses speed.
      const speed=s.bytes*1000/elapsed;
      if(speed<1024**2 || speed<(pool.best||0)*0.8 || !pool.busy)
        pool.challenge={node,epoch:pauseEpoch(),rate:s.bytes/s.ms};
      pool.best=Math.max(speed,(pool.best||0)*0.95);
      pool.stats=null;
    }
  }
  async function compare(pool,d,hash,length,bytes) {
    const current=pool.challenge, generation=pool.cursor;
    pool.testing=true;pool.challenge=null;
    try {
      if (pool.nodes.length===1 && user.alternateServers && !pool.expanded) {
        pool.expanding ??= alternates(user,d,pool.nodes);
        const extra=await pool.expanding;
        if (!pool.expanded) {pool.nodes.push(...extra);pool.expanded=true;}
      }
      if (pool.nodes.length<2 || generation!==pool.cursor || current.epoch!==pauseEpoch() || pool.failure || pool.reason ||
          paused() || user.cancelled?.()) return;
      pool.trials=(pool.trials||0)+1;
      const offset=1+(pool.trials-1)%(pool.nodes.length-1);
      const index=(generation+offset)%pool.nodes.length, candidate=pool.nodes[index];
      if(candidate.busy || candidate.retryAt>now()) return;
      report('正在比较备用 HTTPS 下载节点。');
      const start=now();
      const buf=await load(candidate,d,hash);
      const elapsed=Math.max(1,now()-start);
      check(buf?.length===length && sha(buf)===hash,'下载块校验失败');
      if (pool.failure) throw pool.failure;
      if (pool.cursor===generation && current.epoch===pauseEpoch() && !pool.reason && !paused() && !user.cancelled?.()) {
        candidate.ready=true;
        candidate.rate=bytes/elapsed;
        if (bytes/elapsed > current.rate*1.25) {
          const next=(generation+1)%pool.nodes.length;
          [pool.nodes[next],pool.nodes[index]]=[candidate,pool.nodes[next]];
          pool.cursor++;pool.trials=0;
          report('已切换到较快的 HTTPS 下载节点。');
        } else report('备用节点未明显提速，继续使用原节点。');
      }
      return buf;
    } catch(e) {
      if (!retryable(e)) {pool.failure=e;throw e;}
      report('备用节点暂时不可用，继续使用原节点。');
    } finally {
      pool.stats=null;
      pool.testing=false;
      pool.nextTest=now()+30000;
    }
  }
  return async function fetchChunk(d, hash, length, onRetry = () => {}, compressed = 0) {
    const id = d.owner + ':' + d.id;
    if (!pools.has(id)) pools.set(id, discover(user, d).catch(e=>{
      if(e.code==='ARK-3102' && user.httpChunks===true)return {reason:e};
      throw e;
    }));
    const pool = await pools.get(id);
    if(pool.reason)return backup(pool,d,hash,length,pool.reason);
    if (pool.failure) throw pool.failure;
    const epoch=pauseEpoch();
    if (pool.epoch!==epoch) {
      pool.stats=pool.challenge=null;
      pool.best=0;
      pool.epoch=epoch;
    }
    if (slowSwitch && pool.challenge && !pool.testing && compressed && length &&
        pool.challenge.node===pool.nodes[pool.cursor%pool.nodes.length] && !paused() && !user.cancelled?.()) {
      const result=await compare(pool,d,hash,length,compressed);
      if (result) return result;
    }
    const started = Date.now();
    for (let attempt = 1; ; attempt++) {
      if (user.cancelled?.()) throw Error('已取消任务，保留已下载的数据块。');
      if (pool.reason) return backup(pool,d,hash,length,pool.reason);
      if (pool.failure) throw pool.failure;
      const generation = pool.cursor;
      const node = pool.nodes[generation % pool.nodes.length];
      try {
        // Probe with one real chunk. Other workers wait but fetch their own hashes.
        if (!node.ready) {
          if (!node.probe) {
            node.probe = transfer(pool,node,d,hash,compressed,epoch);
            try {
              const chunk = await node.probe;
              node.ready = true;
              return chunk;
            } finally {
              node.probe = null;
              node.firstWait = null;
            }
          }
          // A cold primary can hold every other worker for its entire timeout.
          // Try up to two more hosts with required hashes, never duplicate the
          // pending one. Fast connections and manual single-host mode stay put.
          if (generation<2 && slowSwitch && compressed && length && pool.nodes.length>generation+1) {
            const probe=node.probe;
            node.firstWait ??= Promise.race([probe.then(()=>false),delay(750).then(()=>true)]);
            if (await node.firstWait) {
              if (pool.failure) throw pool.failure;
              if (user.cancelled?.()) throw Error('已取消任务，保留已下载的数据块。');
              if (pool.cursor!==generation) continue;
              if (node.probe===probe && !node.ready && !paused() && epoch===pauseEpoch()) {
                pool.cursor++;
                report('正在比较备用 HTTPS 下载节点。');
                continue;
              }
              await probe;
            }
          } else await node.probe;
          if (user.cancelled?.()) throw Error('已取消任务，保留已下载的数据块。');
        }
        if (pool.failure) throw pool.failure;
        const selected=compressed && length ? choose(pool,node) : node;
        if(selected!==node) {
          try {
            const chunk=await transfer(pool,selected,d,hash,compressed,epoch);
            check(chunk?.length===length && sha(chunk)===hash,'下载块校验失败');
            selected.ready=true;
            if(!pool.multi){
              pool.multi=true;
              report('已启用多节点并行下载。');
            }
            return chunk;
          } catch(e) {
            if(!retryable(e) || pool.failure) throw e;
            selected.retryAt=now()+30000;
            selected.rate=0;
            if(user.cancelled?.()) throw Error('已取消任务，保留已下载的数据块。');
            onRetry();
          }
        }
        const start=now();
        const result=await transfer(pool,node,d,hash,compressed,epoch);
        if (epoch===pauseEpoch()) observe(pool,node,generation,start,compressed);
        return result;
      } catch (e) {
        if(!retryable(e)) {
          pool.failure=e;
          throw e;
        }
        if (pool.cursor===generation) onRetry();
        const attempts = Math.max(5,pool.nodes.length);
        if (attempt >= attempts || Date.now()-started >= 180000) {
          if (user.httpChunks===true && length) return backup(pool,d,hash,length,e);
          pool.failure = e;
          throw e;
        }
        if (pool.cursor === generation && user.alternateServers && !pool.expanded &&
            generation+1>=Math.min(pool.nodes.length,3)) {
          pool.expanding ??= alternates(user,d,pool.nodes);
          const extra=await pool.expanding;
          if(!pool.expanded){
            pool.expanded=true;
            if (extra.length) {
              const additions = extra.slice();
              // Keep original healthy candidates reachable after trying other cells.
              const head = pool.nodes.length>3 ? additions.splice(0,5) : [];
              pool.nodes.splice(generation+1,0,...head);
              pool.nodes.push(...additions);
            }
          }
        }
        if (pool.cursor === generation) {
          pool.stats=pool.challenge=null;
          node.retryAt=now()+30000;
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
        await wait(pool.nodes.length > 5 ? Math.min(1500,300*attempt) : 900*attempt);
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
module.exports = { UpdateClient, readMetadata, fetchManifest, checkedMetadata, verifyManifests, friendly, signIn, logout, metadata, downloader };
