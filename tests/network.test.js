'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http'),
  https = require('node:https');
const SteamUser = require('steam-user');
const { normalize, resolveRoute, bypassed, activate } = require('../src/network');
const { downloader } = require('../src/connection');
const { open } = require('../src/main');
const system = { mode: 'system' };
const manual = (address) => ({ mode: 'manual', address });
const A = { Host: 'a.example.invalid', https_support: 'optional' };
const B = { Host: 'b.example.invalid', https_support: 'mandatory' };
const d = { id: 1, owner: 5 };
function make(fn, opts = {}) {
  const calls = [],
    events = [],
    delays = [];
  const run = downloader(
    {
      getContentServers: async () => ({
        servers: [A, { ...A }, B, { Host: 'unsafe', https_support: 'none' }],
      }),
      downloadChunk: async (app, id, hash, s) => {
        calls.push([id, s.Host, hash, s.usetokenauth]);
        assert.equal(s.https_support, 'mandatory');
        return { chunk: await fn(s, hash, id) };
      },
    },
    { wait: async (ms) => delays.push(ms), report: (x) => events.push(x), ...opts },
  );
  return { calls, events, delays, run };
}
test('system prefers Windows HTTPS proxy, respects exceptions, falls back to environment or direct', () => {
  const env = { HTTPS_PROXY: 'http://proxy.example.invalid:8999', NO_PROXY: '.local' };
  const win = () => ({
    enabled: true,
    server: 'http=proxy:80;https=127.0.0.1:9981',
    bypass: 'localhost;*.local;<local>',
  });
  assert.equal(resolveRoute(system, win, env).proxy, 'http://127.0.0.1:9981');
  assert(bypassed('cdn.local', 443, win().bypass));
  assert(bypassed('server', 443, win().bypass));
  assert(!bypassed('cdn.steam.invalid', 443, win().bypass));
  assert.equal(resolveRoute(system, () => ({}), env).proxy, env.HTTPS_PROXY);
  assert.equal(resolveRoute(system, () => ({}), {}).proxy, undefined);
  assert.equal(resolveRoute(system, () => ({ pac: true }), env).pac, true);
  assert.equal(resolveRoute({ mode: 'direct' }, () => assert.fail(), env).proxy, undefined);
  assert.equal(
    resolveRoute(manual('127.0.0.1:1234'), () => assert.fail(), env).proxy,
    'http://127.0.0.1:1234',
  );
  for (const address of [
    '',
    'ftp://localhost',
    'http://user:x@localhost:4000',
    'http://localhost:0',
    'http://localhost:90000',
    '127.0.0.1:8080/a',
    '127.0.0.1?query',
    'host\nport',
  ])
    assert.throws(() => normalize(manual(address)));
});
test('proxy dispatcher allows connection reuse and split routing only for game chunks',()=>{
  const cfg=normalize({...manual('127.0.0.1:1234'),directChunks:true});
  assert.equal(cfg.directChunks,true);
  assert.throws(()=>normalize({...cfg,directChunks:'yes'}));
  assert.equal(normalize({mode:'direct',directChunks:true}).directChunks,undefined);
  const route=resolveRoute(cfg);
  const h=activate(route,undefined,false);
  try {
    assert.equal(h.agent.keepAlive,true);
    const req=path=>{
      const r=https.request({hostname:'localhost',port:1,path,agent:h.agent});
      r.on('error',()=>{});r.destroy();
      return r.agent;
    };
    const auth=req('/login'), chunk=req('/depot/2399831/chunk/'+'a'.repeat(40)+'?test=1');
    assert.equal(auth,req('/depot/2399831/manifest/1234'));
    assert.equal(auth,req('/depot/2399831/chunk/invalid'));
    assert.notEqual(auth,chunk);
    assert.equal(chunk,req('/depot/2399831/chunk/'+'b'.repeat(40)));
  }finally{h.close();}
});
test('local proxy receives both explicit-agent HTTPS and steam-user CDN CONNECT; cleanup restores the process', async (t) => {
  const seen = [],
    proxy = http.createServer(),
    prev = https.globalAgent;
  proxy.on('connect', (req, socket) => {
    seen.push(req.url);
    socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => proxy.close());
  const active = activate(resolveRoute(manual('127.0.0.1:' + proxy.address().port)));
  try {
    const attempt = new Promise((_, reject) =>
      https.get('https://auth.example.invalid/test', { agent: active.agent }).on('error', reject),
    );
    await assert.rejects(attempt, /502/);
    const client = new SteamUser({ dataDirectory: null });
    client.getDepotDecryptionKey = async () => ({ key: Buffer.alloc(32) });
    await assert.rejects(client.downloadChunk(5, 1, 'abc', B), /502/);
    const ws = new (require('websocket13').WebSocket)('wss://cm.example.invalid/cmsocket/', {
      connection: { agent: active.agent },
    });
    await new Promise((resolve) => ws.on('error', resolve));
    assert.deepEqual(seen, [
      'auth.example.invalid:443',
      'b.example.invalid:443',
      'cm.example.invalid:443',
    ]);
  } finally {
    active.close();
  }
  assert.equal(https.globalAgent, prev);
});
test('reuses a working endpoint, isolates depots, and ignores duplicate or insecure nodes', async () => {
  const q = make(async (s, hash, id) => {
    if (id === 1 && s.Host === A.Host) throw Error('HTTP error 503');
    return hash;
  });
  for (const hash of ['a', 'b', 'c']) assert.equal(await q.run(d, hash), hash);
  await q.run({ ...d, id: 2 }, 'd');
  assert.deepEqual(
    q.calls.map((x) => x[1]),
    [A.Host, B.Host, B.Host, B.Host, A.Host],
  );
  assert.equal(q.events.length, 1);
  assert.deepEqual(q.delays, [900]);
});
test('concurrent chunks share a probe and one switch but never each other’s bytes', async () => {
  const q = make(async (s, hash) => {
    if (s.Host === A.Host) throw Error('Request timed out');
    return hash;
  });
  const hashes = ['aa', 'bb', 'cc', 'dd'];
  assert.deepEqual(await Promise.all(hashes.map((h) => q.run(d, h))), hashes);
  assert.equal(q.calls.filter((x) => x[1] === A.Host).length, 1);
  assert.equal(q.events.length, 1);
});
test('one legitimate CDN authorization retry, permanent denials stop the pool', async () => {
  for (const status of [401, 403, 407, 429]) {
    const q = make(async () => {
      throw Error('HTTP error ' + status);
    });
    await assert.rejects(q.run(d, 'x'));
    await assert.rejects(q.run(d, 'next'));
    assert.equal(q.calls.length, status === 403 ? 2 : 1);
    assert.equal(q.events.length, 0);
  }
  const q = make(async () => {
    throw Error('HTTP error 502');
  });
  await assert.rejects(q.run(d, 'x'));
  assert.equal(q.calls.length, 5);
  assert.deepEqual(q.delays, [900, 1800, 2700, 3600]);
});
test('network configuration requires a valid page nonce and origin', async (t) => {
  let called = false;
  const { server, url, origin } = await open({
    state: {},
    configure() {
      called = true;
    },
  });
  t.after(() => server.close());
  for (const headers of [
    { origin },
    { origin: 'https://other.invalid', 'x-ark-page': url.split('#')[1] },
  ]) {
    const res = await fetch(origin + '/network', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: '{"mode":"direct"}',
    });
    assert.equal(res.status, 403);
  }
  assert(!called);
});
