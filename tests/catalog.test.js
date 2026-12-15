'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const L = require('../src/local');
const E = require('../src/engine');
const { APP, BASE, products, localCatalog, mergeCatalog, enrichCatalog } = require('../src/catalog');
const { openProducts } = require('../src/steam-catalog');
const maps = products.filter((p) => p.id && p.id !== BASE);
const base = products.find((p) => p.id === BASE);
const nop = () => {};

function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-dlc-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function game(rows) {
  const section = rows.map(({ id, owner }) => '"' + id + '" { "manifest" "100" "size" "8" ' +
    (owner === APP ? '' : '"dlcappid" "' + owner + '"') + ' }').join('\n');
  const text = '"AppState" {\n"appid" "2399830"\n"installdir" "ARK Survival Ascended"\n' +
    '"buildid" "10"\n"TargetBuildID" "11"\n"StateFlags" "550"\n"SizeOnDisk" "' + rows.length * 8 +
    '"\n"InstalledDepots" {\n' + section + '\n}\n}';
  return { ...L.parse(text), text };
}

function manifest(id, version) {
  const data = version === 100 ? ['AAAA', 'BBBB'] : ['BBBB', 'AAAA', 'CCCC'];
  return {
    depot_id: id, gid_manifest: version,
    files: [{
      filename: id + '.bin', size: data.length * 4, sha_content: L.sha(data.join('')),
      chunks: data.map((part, i) => ({
        offset: i * 4, cb_original: 4, cb_compressed: 3, sha: L.sha(part),
      })),
    }],
  };
}

test('all 1,024 map installation combinations keep absent DLC out of plan, reserve and Steam records', (t) => {
  const mem=t.mock.method(os,'freemem',()=>8*2**30);
  assert.equal(maps.length, 10);
  assert.equal(products.filter((p) => !p.id).length, 10);
  assert.equal(new Set(products.map((p) => p.owner)).size, products.length);
  for (const { zh, en } of products) assert(zh && en);
  for (let mask = 0; mask < 2 ** maps.length; mask++) {
    const low = mask % 2 === 1;
    mem.mock.mockImplementation(()=>low ? 0 : 8*2**30);
    const selected = [base, ...maps.filter((_, i) => mask & (1 << i))];
    const g = game(selected);
    const catalog = localCatalog(g);
    assert.equal(catalog.length, products.length);
    assert.deepEqual(g.depots.map((d) => d.id), selected.map((p) => p.id));
    const jobs = g.depots.map((d) => E.makeJob({ ...d, target: '101' }, manifest(d.id, 100), manifest(d.id, 101)));
    const stats = E.summarize(jobs);
    assert.equal(stats.download, 3 * selected.length);
    assert.equal(stats.spill,low ? 4096 : 0);
    assert.equal(stats.reserve, 256 * 1024 ** 2 + 8 * selected.length + (low ? 4096 : 0));
    assert.equal(stats.verify, 12 * selected.length);
    const next = L.parse(E.buildRecord(g, jobs));
    assert.equal(next.size, selected.length * 12);
    assert.deepEqual(next.depots.map((d) => [d.id, d.owner, d.old]), selected.map((d) => [d.id, d.owner, '101']));
  }
});

test('full DLC and partial installations run through local planning, prefetch, write and verification', async (t) => {
  // Stand in only for binary deserialization. Real temporary .delta and .manifest paths
  // include uninstalled maps to prove the planner ignores leftover cache files.
  t.mock.method(require('steam-user/components/content_manifest.js'), 'parse', (buf) => JSON.parse(buf));
  for (const selection of [[base, ...maps], [base, maps[0], maps[6]], [base]]) {
    const root = temp(t);
    const g = { ...game(selection), root, apps: root, steam: root, work: path.join(root, 'work') };
    for (const dir of ['downloading', 'depotcache']) fs.mkdirSync(path.join(root, dir));
    for (const { id } of [base, ...maps]) {
      fs.writeFileSync(path.join(root, 'downloading', 'depot_' + id + '_100_101.delta'), '');
      for (const version of [100, 101]) {
        fs.writeFileSync(path.join(root, 'depotcache', id + '_' + version + '.manifest'),
          JSON.stringify(manifest(id, version)));
      }
    }
    const apps = { [APP]: { appinfo: { depots: { branches: { public: { buildid: '11' } } } } } };
    for (const { owner, id } of selection) {
      fs.writeFileSync(path.join(root, id + '.bin'), 'AAAABBBB');
      apps[owner] ??= { appinfo: { depots: {} } };
      apps[owner].appinfo.depots[id] = { manifests: { public: { gid: '101' } } };
    }
    const { jobs, totals } = E.localPlan(g);
    assert.equal(jobs.length, selection.length);
    E.checkRemote(g, jobs, apps);
    E.validateSource(g, jobs, false);
    await E.verifyOld(g, jobs);
    const fetched = [];
    await E.prefetch(g, jobs, async (d, hash) => {
      fetched.push(d.id);
      assert.equal(hash, L.sha('CCCC'));
      return Buffer.from('CCCC');
    }, nop, nop);
    assert.deepEqual(fetched, selection.map((d) => d.id));
    assert.equal(E.cacheSize(g, jobs), totals.cache);
    for (const job of jobs) await E.writeJob(g, job, () => assert.fail('unexpected download'), nop, false);
    await E.verifyNew(g, jobs, nop);
    for (const d of selection) assert.equal(fs.readFileSync(path.join(root, d.id + '.bin'), 'utf8'), 'BBBBAAAACCCC');
    const next = L.parse(E.buildRecord(g, jobs));
    assert.equal(next.depots.length, selection.length);
    assert.equal(fs.readdirSync(root).filter((f) => f.endsWith('.bin')).length, selection.length);
    E.cleanup(g, jobs);
    assert.equal(E.cacheSize(g, jobs), 0);
  }
});

const owner = 9100000, id = 9100001;
const future = { appid: owner, common: { parent: APP, type: 'DLC', name: 'New Isles',
  name_localized: { schinese: '新岛' } }, depots: {
    [id]: { dlcappid: owner }, 9100002: { dlcappid: owner, config: { oslist: 'linux' } },
    9100003: { depotfromapp: 1 }, 9100004: { dlcappid: owner, config: { oslist: 'windows' } },
  } };
const rootInfo = { appid: APP, extended: { listofdlc: '9100000,9100000,not-an-id' } };
test('new DLC can use multiple Windows depots, distinct owner, localized names and parent depot records', () => {
  const installed = game([base, { owner, id }]).depots;
  const data = { [APP]: rootInfo, [owner]: future };
  const rows = mergeCatalog(products, installed, (k) => data[k]).filter((r) => r.owner === owner);
  assert.deepEqual(rows.map((r) => r.id), [id, 9100004]);
  assert(rows.every((r) => r.zh === '新岛' && r.en === 'New Isles'));
  assert.equal(mergeCatalog(products, [], (k) => data[k]).length, products.length + 2);
  const baseData = { depots: { [id]: { dlcappid: owner }, 228989: { depotfromapp: 228980 } } };
  const fromParent = mergeCatalog(products, [], (k) => k === APP ? baseData : undefined);
  assert(fromParent.some((r) => r.id === id && r.owner === owner));
  assert(!fromParent.some((r) => r.id === 228989));
});

test('Steam product lookup is optional and never issues content requests or mutates installed records', async () => {
  const installed = game([base]).depots;
  const before = JSON.stringify(installed);
  const apps = { [APP]: { appinfo: rootInfo } };
  const calls = [];
  const rows = await enrichCatalog(products, installed, apps, {
    async getProductInfo(...args) {
      calls.push(args);
      return { apps: { [owner]: { appinfo: future } } };
    },
  });
  assert.deepEqual(calls, [[[owner], [], false]]);
  assert.equal(rows.find((r) => r.id === id).en, 'New Isles');
  const fallback = await enrichCatalog(products, installed, apps, {
    async getProductInfo() { throw Error('offline'); },
  });
  assert(fallback.find((r) => r.owner === owner).unknown);
  assert.deepEqual(JSON.stringify(installed), before);
  const foreign = mergeCatalog(products, [], (k) => k === APP ? rootInfo :
    { ...future, common: { ...future.common, parent: 1 } });
  assert(!foreign.some((r) => r.en === 'New Isles'));
});

function appCache(version) {
  const keys = [];
  function num(n) { const buf = Buffer.alloc(4); buf.writeUInt32LE(n); return buf; }
  const str = (s) => Buffer.from(s + '\0');
  const indexed = version === 41;
  function encode(fields) {
    const pieces = [];
    for (const [key, value] of Object.entries(fields)) {
      if (!keys.includes(key)) keys.push(key);
      const type = typeof value === 'string' ? 1 : typeof value === 'number' ? 2 : 0;
      pieces.push(Buffer.from([type]), indexed ? num(keys.indexOf(key)) : str(key),
        type === 1 ? str(value) : type === 2 ? num(value) : encode(value));
    }
    return Buffer.concat([...pieces, Buffer.from([8])]);
  }
  const entries = [rootInfo, future].map((appinfo) => {
    const data = encode({ appinfo });
    return Buffer.concat([num(appinfo.appid), num(60 + data.length), Buffer.alloc(60), data]);
  });
  const records = Buffer.concat([...entries, num(0)]);
  const header = Buffer.concat([num(0x07564400 + version), num(1)]);
  return indexed ? Buffer.concat([header, num(16 + records.length), num(0), records, num(keys.length), ...keys.map(str)])
    : Buffer.concat([header, records]);
}

test('local Steam product cache v28 and v29, truncation, unknown formats and unavailable data', (t) => {
  const steam = temp(t);
  const g = { ...game([base]), steam };
  fs.mkdirSync(path.join(steam, 'appcache'));
  const file = path.join(steam, 'appcache', 'appinfo.vdf');
  for (const version of [0x28, 0x29]) {
    fs.writeFileSync(file, appCache(version));
    const cache = openProducts(steam);
    try { assert.equal(cache.get(owner).common.name, 'New Isles'); } finally { cache.close(); }
    assert.equal(localCatalog(g).find((r) => r.id === id).zh, '新岛');
  }
  for (const broken of [Buffer.alloc(48), appCache(41).subarray(0, 50), Buffer.alloc(3)]) {
    fs.writeFileSync(file, broken);
    assert.equal(localCatalog(g).length, products.length);
  }
});
