'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { EAuthSessionGuardType: Guard } = require('steam-session');
const { prompt, passwordLogin } = require('../src/password');
const { friendly, signIn, logout } = require('../src/connection');
const { diagnostic } = require('../src/diagnostics');

function mock(types) {
  const session = new EventEmitter(),
    notes = [];
  const data = ['example', 'private-fixture', 'TEST1'];
  session.refreshToken = 'mock-grant';
  session.cancelLoginAttempt = () => {
    session.closed = true;
  };
  const approve = () => setImmediate(() => session.emit('authenticated'));
  session.startWithCredentials = async (value) => {
    assert.equal(value.accountName, 'example');
    assert.equal(value.password, 'private-fixture');
    if (
      !types.length ||
      types.includes(Guard.DeviceConfirmation) ||
      types.includes(Guard.EmailConfirmation)
    )
      approve();
    return { actionRequired: !!types.length, validActions: types.map((type) => ({ type })) };
  };
  session.submitSteamGuardCode = async (code) => {
    assert.equal(code, 'TEST1');
    approve();
  };
  const ctx = {},
    options = { session, ask: async () => data.shift() };
  return {
    run: () => passwordLogin(ctx, (msg) => notes.push(msg), options),
    ctx,
    session,
    options,
    notes,
    data,
  };
}
test('interactive terminal input is hidden, rejects pipes and restores terminal after cancel', async () => {
  const input = new PassThrough(),
    out = new PassThrough();
  let printed = '';
  out.on('data', (buf) => (printed += buf.toString()));
  const abort = new AbortController();
  assert.throws(() => prompt('test', abort.signal, input, out));
  input.isTTY = out.isTTY = true;
  input.setRawMode = (value) => {
    input.raw = value;
  };
  const answer = prompt('test', abort.signal, input, out);
  input.write('dummy-secret\r');
  assert.equal(await answer, 'dummy-secret');
  assert(!printed.includes('dummy-secret'));
  assert(!input.raw);
  const english = prompt('Steam 邮箱验证码', abort.signal, input, out, 'en');
  input.write('example-code\r');
  assert.equal(await english, 'example-code');
  assert(printed.includes('Steam email code') && printed.includes('hidden input'));
  assert(!printed.includes('example-code'));
  const interrupted = prompt('test', abort.signal, input, out);
  abort.abort();
  await assert.rejects(interrupted, /取消/);
  assert(!input.raw);
});
test('password method supports email, device and out-of-band Steam Guard without logging input', async () => {
  for (const types of [
    [],
    [Guard.EmailCode],
    [Guard.DeviceCode],
    [Guard.DeviceConfirmation],
    [Guard.EmailConfirmation],
  ]) {
    const a = mock(types);
    assert.equal(await a.run(), 'mock-grant');
    assert(a.session.closed && !a.ctx.cancelLogin);
    assert.equal(a.session.refreshToken, null);
    assert(!/private-fixture|example|TEST1|mock-grant/.test(JSON.stringify(a.notes)));
    assert.equal(
      a.data.length,
      types.includes(Guard.EmailCode) || types.includes(Guard.DeviceCode) ? 0 : 1,
    );
  }
});
test('login cancellation, timeout and invalid password do not retry', async () => {
  const a = mock([]);
  a.options.ask = () => new Promise(() => {});
  const pending = a.run();
  a.ctx.cancelLogin();
  await assert.rejects(pending, /取消/);
  assert(a.session.closed);
  const b = mock([]);
  b.options.ask = a.options.ask;
  b.options.timeout = 15;
  await assert.rejects(b.run(), /timeout/);
  assert(b.session.closed);
  const c = mock([]);
  let requests = 0;
  c.session.startWithCredentials = async () => {
    requests++;
    throw Object.assign(Error('InvalidPassword'), { eresult: 5 });
  };
  await assert.rejects(c.run(), /InvalidPassword/);
  assert.equal(requests, 1);
  assert(c.session.closed);
});
test('password sign-in connects using the assistant grant and never calls QR or storage unless selected', async () => {
  const ctx = {};
  const value =
    'mock.' +
    Buffer.from(
      JSON.stringify({
        iss: 'steam',
        aud: ['client'],
        sub: '10000000000000000',
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ).toString('base64url') +
    '.demo';
  const client = new EventEmitter();
  client.logOn = (details) => {
    assert.deepEqual(details, { refreshToken: value });
    client.emit('readyForUpdate');
  };
  client.logOff = () => {};
  const result = await signIn(
    ctx,
    () => assert.fail(),
    { method: 'password', remember: false, profile: { save: () => assert.fail() } },
    { password: async () => value, make: () => client, scan: () => assert.fail() },
  );
  assert.equal(result, client);
  logout(ctx);
});
test('HTTP errors and Steam results are distinct, feedback never contains raw text', () => {
  const err = Object.assign(Error('HTTP error 304 private-example'), { path: 'C:\\private' });
  assert.deepEqual(diagnostic('download', err), { stage: '下载数据', code: 'HTTP 304' });
  assert(friendly(err).includes('缓存'));
  assert(friendly(Error('HTTP error 403')).includes('未批准'));
  assert.equal(diagnostic('auth', { eresult: 304 }).code, 'Steam EResult 304');
  assert.equal(diagnostic('bad-data', Error('file 304')).code, 'UNKNOWN');
  assert.equal(diagnostic('verify', { code: 'ENOSPC' }).code, 'ENOSPC');
  assert(!friendly(Error('助手测试 private-example'), 'auth').includes('private-example'));
});
