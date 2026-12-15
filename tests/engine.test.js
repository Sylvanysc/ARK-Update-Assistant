'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const E = require('../src/engine'),
  L = require('../src/local');
const { downloader } = require('../src/connection');
const { open } = require('../src/main');
const raw =
  '"AppState"\n{\n"appid" "2399830"\n"installdir" "ARK Survival Ascended"\n"buildid" "10"\n"TargetBuildID" "11"\n"SizeOnDisk" "16"\n"BytesToStage" "20"\n"BytesToDownload" "4"\n"StateFlags" "550"\n"InstalledDepots"\n{\n"2399831" { "manifest" "111" "size" "12" }\n"2849450" { "manifest" "555" "size" "4" "dlcappid" "2849450" }\n}\n}\n';
const d = { ...L.parse(raw).depots[0], target: '112' };
function file(name, str) {
  const buf = Buffer.from(str);
  const chunks = [];
  for (let i = 0; i < buf.length; i += 4) {
    const part = buf.subarray(i, i + 4);
    chunks.push({ sha: L.sha(part), offset: i, cb_original: part.length, cb_compressed: part.length });
  }
  return { filename: name, size: buf.length, sha_content: L.sha(buf), chunks };
}
const manifest = (str) => ({ files: [file('sample.bin', str)] });
const gen = () => E.makeJob(d, manifest('AAAABBBBCCCC'), manifest('BBBBAAAADDDDCCCC'));
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-tests-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const sample = path.join(root, 'sample.bin');
  fs.writeFileSync(sample, 'AAAABBBBCCCC');
  return { root, work: path.join(root, 'workspace'), sample };
}
const noop = () => {},
  fetch = async () => Buffer.from('DDDD');
test('missing installation, authorization cancellation and cleanup', async (t) => {
  const { create } = require('../src/controller'),
    net = require('../src/connection');
  const g = { ...fixture(t), ...L.parse(raw), free: 10 * 1024 ** 3, text: raw };
  const c = create(require('../src/profile').profile(g.root)),
    wait = async () => {
      for (let i = 0; c.state.busy && i < 100; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(c.state.busy, false);
    };
  t.mock.method(L, 'client', () => ({ steam: false, active: false, game: false }));
  let found = null;
  t.mock.method(L, 'locate', () => found);
  c.action('scan');
  await wait();
  assert.equal(c.state.phase, 'missing');
  assert.throws(() => c.action('start'));
  found = g;
  t.mock.method(E, 'localPlan', () => ({ jobs: [gen()], totals: E.summarize([gen()]) }));
  t.mock.method(E, 'checkIdle', noop);
  t.mock.method(
    net,
    'signIn',
    (ctx, display) =>
      new Promise((resolve, reject) => {
        ctx.cancelLogin = () => reject(Error('已取消授权'));
        display('mock-qr');
      }),
  );
  c.action('scan-legacy');
  await wait();
  assert.equal(c.state.phase, 'ready');
  assert.throws(() => c.action('start-remember'), /安全声明/);
  c.action('notice-once');
  c.action('start');
  assert.equal(c.state.phase, 'auth');
  assert.equal(c.state.qr, 'mock-qr');
  c.action('cancel');
  await wait();
  assert.equal(c.state.qr, null);
  assert.equal(c.state.authorized, false);
  assert.equal(c.state.message, '已取消授权');
  assert.deepEqual(fs.readdirSync(g.work), []);
  assert.equal(fs.readFileSync(g.sample, 'utf8'), 'AAAABBBBCCCC');
});
test('retain installed DLC records when updating one depot', () => {
  const g = { ...L.parse(raw), text: raw },
    j = gen();
  const result = L.parse(E.buildRecord(g, [j]));
  assert.equal(result.size, 20);
  assert.equal(result.build, '11');
  assert.equal(result.depots[1].old, '555');
  assert.equal(result.depots[1].owner, 2849450);
  assert.equal(result.depots[0].old, '112');
  const apps = {
    2399830: {
      appinfo: {
        depots: {
          branches: { public: { buildid: 11 } },
          2399831: { manifests: { public: { gid: '112' } } },
        },
      },
    },
    2849450: { appinfo: { depots: { 2849450: { manifests: { public: { gid: '555' } } } } } },
  };
  E.checkRemote(g, [j], apps);
  delete apps[2849450];
  assert.throws(() => E.checkRemote(g, [j], apps));
});
test('reject unsafe paths, missing blocks and deletes', () => {
  for (const s of [
    '../outside.bin',
    'dir\\..\\binary',
    'D:\\ark.exe',
    'ShooterGame/Saved/file',
    'a:b',
    'mods/a',
    'foo/CON',
    'file.',
    '.. /x',
  ]) {
    assert.throws(() => L.confined(process.cwd(), s), s);
  }
  assert.equal(E.makeJob(d, manifest('A'), { files: [] }).counts.removed, 1);
  const m = manifest('abc');
  m.files[0].chunks[0].offset = 1;
  assert.throws(() => E.makeJob(d, manifest('biz'), m));
});
test('original hash, pause gate, verified cache, overlap, growth, post-write hash', async (t) => {
  const g = fixture(t),
    j = gen(),
    stats = E.summarize([j]);
  E.validateSource(g, [j], false);
  assert.equal(stats.download, 4);
  assert.equal(stats.verify, 16);
  await E.verifyOld(g, [j]);
  await assert.rejects(
    E.prefetch(g, [j], fetch, noop, async () => {
      throw Error('cancel');
    }),
  );
  await assert.rejects(E.prefetch(g, [j], async () => Buffer.from('bad'), noop, noop));
  assert.equal(fs.readFileSync(g.sample, 'utf8'), 'AAAABBBBCCCC');
  await E.prefetch(g, [j], fetch, noop, noop);
  const never = () => assert.fail('unexpected fetch');
  await E.prefetch(g, [j], never, noop, noop);
  let done = 0;
  await E.writeJob(g, j, never, (n) => (done += n), false);
  assert.equal(done, stats.patch);
  assert.equal(fs.readFileSync(g.sample, 'utf8'), 'BBBBAAAADDDDCCCC');
  await E.verifyNew(g, [j], noop);
  await assert.rejects(E.verifyOld(g, [j]));
  fs.writeFileSync(g.sample, 'CCCDAAAADDDDCCCC');
  await assert.rejects(E.verifyNew(g, [j], noop));
});
test('resume after interrupted write revalidates destinations and re-fetches lost blocks', async (t) => {
  const g = fixture(t),
    j = gen();
  await E.prefetch(g, [j], fetch, noop, noop);
  await assert.rejects(
    E.writeJob(
      g,
      j,
      fetch,
      () => {
        throw Error('interrupt');
      },
      false,
    ),
    /interrupt/,
  );
  const repair = async (_, sha) =>
    Buffer.from(['AAAA', 'BBBB', 'CCCC', 'DDDD'].find((x) => L.sha(x) === sha));
  await E.writeJob(g, gen(), repair, noop, true);
  await E.verifyNew(g, [j], noop);
});
test('Steam content authorization is attempted once after a 403 and only over HTTPS', async () => {
  let calls = 0;
  const user = {
    getContentServers: async () => ({
      servers: [{ Host: 'example.invalid', https_support: 'optional' }],
    }),
    downloadChunk: async (app, id, h, s) => {
      calls++;
      assert.equal(app, 2849450);
      assert.equal(s.https_support, 'mandatory');
      if (!s.usetokenauth) throw Error('HTTP error 403');
      return { chunk: 'ok' };
    },
  };
  const download = downloader(user);
  assert.equal(await download({ owner: 2849450, id: 2849450 }, 'test'), 'ok');
  assert.equal(calls, 2);
});
test('dashboard is local, ignores requests without nonce and rejects foreign origins', async (t) => {
  const { server, url, origin } = await open({
    state: { phase: 'test' },
    action: () => assert.fail('unexpected action'),
  });
  t.after(() => server.close());
  const headers = { 'x-ark-page': url.split('#')[1] };
  assert.equal((await global.fetch(origin + '/status')).status, 403);
  assert.equal((await global.fetch(origin + '/status', { headers })).status, 200);
  assert.equal(
    (
      await global.fetch(origin + '/action', {
        method: 'POST',
        headers: { ...headers, origin: 'https://example.invalid' },
        body: 'start',
      })
    ).status,
    403,
  );
});
