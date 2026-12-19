'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { EventEmitter } = require('node:events');
const { profile } = require('../src/profile'),
  { create } = require('../src/controller');
const { signIn, logout } = require('../src/connection');
const grant = (name, exp = 3600) =>
  'fixture.' +
  Buffer.from(
    JSON.stringify({
      iss: 'steam',
      aud: ['client'],
      sub: '10000000000000000',
      exp: Math.floor(Date.now() / 1000) + exp,
    }),
  ).toString('base64url') +
  '.' +
  name;
function temp(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-profile-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return base;
}
function mock(t, remember = true) {
  const base = temp(t),
    db = profile(base),
    messages = [],
    calls = [];
  const ctx = { cancel: false },
    options = { profile: db, remember, report: (...args) => messages.push(args) };
  const env = { base, ctx, db, options, messages, calls, scans: 0, failures: [] };
  env.run = () =>
    signIn(ctx, () => {}, options, {
      scan: async () => {
        env.scans++;
        return grant('first');
      },
      make: (settings) => {
        assert.equal(settings.dataDirectory, null);
        const user = new EventEmitter();
        user.logOff = () => (user.offline = true);
        user.logOn = ({ refreshToken }) => {
          calls.push({ refreshToken, renew: settings.renewRefreshTokens });
          const failure = env.failures.shift();
          if (failure === 'hold') return;
          if (failure === 'guard') return user.emit('steamGuard');
          if (failure) return user.emit('error', failure);
          user.emit('readyForUpdate');
        };
        return user;
      },
    });
  return env;
}
test('Windows CurrentUser DPAPI survives a new instance, rotates, forgets and never exposes the grant', async (t) => {
  const a = mock(t);
  const first = await a.run();
  assert.equal(a.scans, 1);
  const old = a.calls[0].refreshToken;
  assert.equal(profile(a.base).load(), old);
  const dir = path.join(a.base, 'ARK-Update-Assistant');
  assert.deepEqual(fs.readdirSync(dir), ['session-v1.dpapi']);
  const bytes = fs.readFileSync(path.join(dir, 'session-v1.dpapi'));
  assert(!bytes.includes(old) && !bytes.includes(Buffer.from(old).toString('base64')));
  logout(a.ctx);
  a.options.profile = profile(a.base);
  const second = await a.run();
  assert(first.offline);
  assert.equal(a.scans, 1);
  assert.deepEqual(a.calls[1], { refreshToken: old, renew: true });
  const renewed = grant('new');
  second.emit('refreshToken', renewed);
  assert.equal(a.db.load(), renewed);
  const controller = create(a.db);
  assert(controller.state.saved);
  assert(!JSON.stringify([a.messages, controller.state]).includes('fixture.'));
  logout(a.ctx);
  controller.action('forget');
  second.emit('refreshToken', grant('late'));
  assert(!a.db.saved() && !controller.state.saved);
  assert.deepEqual(fs.readdirSync(dir), []);
});
test('session only, rejected QR and cancellation cannot persist a new login', async (t) => {
  const a = mock(t, false);
  await a.run();
  logout(a.ctx);
  assert(!a.db.saved());
  a.options.remember = true;
  a.failures.push(Error('denied'), 'hold');
  await assert.rejects(a.run(), /denied/);
  assert(!a.db.saved());
  const attempt = a.run();
  await new Promise((resolve) => setImmediate(resolve));
  a.ctx.cancel = true;
  a.ctx.cancelLogin();
  await assert.rejects(attempt, /取消/);
  assert(!a.db.saved());
});
test('invalid, expired or revoked authorization falls back to QR once', async (t) => {
  const a = mock(t);
  a.db.save(grant('expired', -1));
  await a.run();
  logout(a.ctx);
  assert.equal(a.calls.length, 1);
  const file = path.join(a.base, 'ARK-Update-Assistant', 'session-v1.dpapi');
  fs.writeFileSync(file, 'corrupt');
  await a.run();
  logout(a.ctx);
  a.failures.push(Object.assign(Error('Revoked'), { eresult: 26 }));
  await a.run();
  logout(a.ctx);
  a.failures.push('guard');
  await a.run();
  logout(a.ctx);
  assert.equal(a.scans, 4);
  assert.equal(a.calls.length, 6);
  assert(a.db.saved());
});
test('network failures and access denials keep valid authorization without a QR retry', async (t) => {
  const a = mock(t);
  const existing = grant('keep');
  a.db.save(existing);
  for (const err of [Error('timeout'), Object.assign(Error('AccessDenied'), { eresult: 15 })]) {
    a.failures.push(err);
    await assert.rejects(a.run(), err);
    assert.equal(a.db.load(), existing);
  }
  assert.equal(a.scans, 0);
});
test('encryption failure is visible and has no plaintext fallback', async (t) => {
  const a = mock(t);
  a.options.profile = profile(a.base, () => {
    throw Error('DPAPI unavailable');
  });
  await a.run();
  logout(a.ctx);
  assert(a.messages.some(([, warn]) => warn));
  assert.deepEqual(fs.readdirSync(a.base), []);
});
test('real client adapter waits for renewal, handles rejection before updating and saves rotations', async (t) => {
  const SteamUser = require('steam-user');
  const a = mock(t);
  a.db.save(grant('initial'));
  let rejectRenewal = true;
  t.mock.method(SteamUser.prototype, 'logOn', function () {
    this.steamID = {};
    void this._handleLogOnResponse({ eresult: 1 });
  });
  t.mock.method(SteamUser.prototype, 'logOff', function () {
    this.steamID = null;
  });
  t.mock.method(SteamUser.prototype, '_handleLogOnResponse', async function () {
    this.emit('loggedOn');
    await new Promise((resolve) => setImmediate(resolve));
    if (rejectRenewal) throw Error('simulated outage');
    this.emit('refreshToken', grant('rotation'));
  });
  await assert.rejects(
    signIn(a.ctx, () => {}, a.options),
    /续期失败/,
  );
  rejectRenewal = false;
  const client=await signIn(a.ctx, () => {}, a.options);
  let calls=0;
  t.mock.method(client,'_apiRequest',async (method,iface,name)=>{
    assert.equal(name,'GetServersForSteamPipe');
    calls++;
    return {response:{servers:[{type:'CDN',host:'example.invalid',https_support:'mandatory'}]}};
  });
  for(const app of [2399830,2399830,42]){
    const {servers}=await client.getContentServers(app);
    assert.equal(servers[0].Host,'example.invalid');
  }
  assert.equal(calls,1);
  logout(a.ctx);
  assert(a.db.load().endsWith('.rotation'));
});
test('notice acknowledgement, persistent dismissal and reset are independent of login', (t) => {
  const base = temp(t),
    start = () => create(profile(base));
  const first = start();
  assert(first.state.noticeRequired);
  first.action('notice-once');
  assert(!first.state.noticeRequired);
  const second = start();
  assert(second.state.noticeRequired);
  second.action('notice-hide');
  assert(!start().state.noticeRequired);
  second.action('forget');
  assert(start().state.noticeHidden);
  second.action('notice-reset');
  assert(start().state.noticeRequired);
});

test('QR retries once before display, never after display or access denial', async t=>{
  const {friendly}=require('../src/connection');
  for(const [code,shown,expected,pattern] of [
    ['ETIMEDOUT',false,2,/二维码超时/],['ETIMEDOUT',true,1,/手机确认超时/],
    ['EACCES',false,1,/网络连接/],['CERT_HAS_EXPIRED',false,1,/证书/]
  ]){
    const a=mock(t,false);let scans=0;
    await assert.rejects(signIn(a.ctx,()=>{},a.options,{
      wait:async()=>{},scan:async(_,display)=>{
        scans++;if(shown)display('example');
        throw Object.assign(Error('failed'),{code,syscall:'connect'});
      }
    }),e=>{assert.match(friendly(e,'auth'),pattern);return true;});
    assert.equal(scans,expected);
  }
  assert.equal(require('../src/diagnostics').codeOf({code:'EACCES',syscall:'open',path:'file'}),'EACCES');
});
test('saved session timeout gives specific guidance and preserves the grant',async t=>{
  const a=mock(t);
  a.db.save(grant('previous'));a.failures.push(Error('timeout'));
  await assert.rejects(a.run(),e=>/登录服务器超时/.test(require('../src/connection').friendly(e,'auth')));
  assert.equal(a.scans,0);assert(a.db.saved());
});

test('cancelling a pending QR request closes it immediately and again on late resolution',async t=>{
  const a=mock(t,false),proto=require('steam-session').LoginSession.prototype;
  let resolve,stops=0;
  t.mock.method(proto,'startWithQR',()=>new Promise(r=>{resolve=r;}));
  t.mock.method(proto,'cancelLoginAttempt',()=>{stops++;});
  const run=signIn(a.ctx,url=>assert.equal(url,null),a.options);
  a.ctx.cancel=true;
  a.ctx.cancelLogin();
  await assert.rejects(run,/已取消/);
  assert.equal(stops,1);
  resolve({qrChallengeUrl:'late'});
  await new Promise(r=>setImmediate(r));
  assert.equal(stops,2);
  assert.equal(a.ctx.session,null);
});
