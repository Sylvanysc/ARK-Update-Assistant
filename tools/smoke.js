'use strict';
const assert = require('assert/strict'),
  { spawn } = require('child_process'),
  fs = require('fs'),
  path = require('path'),
  os = require('os');
const { once } = require('events');
async function test() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-portable-'));
  const exe = path.join(dir, 'ARK-Update-Assistant.exe');
  fs.copyFileSync(path.resolve(process.argv.includes('--versioned')
    ? 'dist/v' + require('../package.json').version + '/ARK-Update-Assistant.exe'
    : 'dist/ARK-Update-Assistant.exe'), exe);
  const child = spawn(exe, ['--no-browser'], {
    cwd: dir,
    env: { ...process.env, LOCALAPPDATA: dir },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d;
  });
  const timer = setTimeout(() => child.kill(), 35000);
  try {
    const [first] = await once(child.stdout, 'data');
    const url = first.toString().match(/http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64}/)[0];
    const { origin, hash } = new URL(url);
    const headers = { 'X-ARK-Page': hash.slice(1), Origin: origin };
    for (const part of ['/', '/app.js', '/i18n.js', '/style.css', '/themes.css', '/themes.js', '/island.svg', '/terminal', '/terminal.js', '/terminal.css']) {
      const response = await fetch(origin + part);
      assert.equal(response.status, 200);
      const asset = part === '/' ? 'index.html' : part === '/terminal' ? 'terminal.html' : part.slice(1);
      assert.equal(await response.text(), fs.readFileSync(path.join('web',asset),'utf8'), asset);
    }
    assert(Buffer.from(await (await fetch(origin+'/scorched.png')).arrayBuffer()).equals(fs.readFileSync('web/scorched.png')));
    let data;
    do {
      await new Promise((resolve) => setTimeout(resolve, 200));
      data = await (await fetch(origin + '/status', { headers })).json();
    } while (data.phase === 'scan');
    assert.equal(data.mode,'client');
    console.log('Standalone scan', data.phase, 'depots', data.install?.depots.length);
    assert(['online', 'current', 'ready', 'missing', 'blocked'].includes(data.phase));
    if (data.install) {
      const ids = new Set(data.install.depots.map((d) => d.id));
      const present = data.catalog.filter((d) => ids.has(d.id));
      assert.equal(present.length, ids.size);
      assert(present.every((d) => d.en && d.zh));
      console.log('Catalog installed / not installed / other:', present.length,
        data.catalog.filter((d) => d.id && !ids.has(d.id)).length, data.catalog.filter((d) => !d.id).length);
    }
    assert(data.noticeRequired && !data.saved);
    assert.equal(data.backup.status, 'idle');
    assert.equal((await fetch(origin + '/progress')).status, 403);
    const feed = await (await fetch(origin + '/progress', { headers })).json();
    assert.deepEqual(feed.trace, []);
    assert(!('backup' in feed || 'qr' in feed));
    for (const body of ['backup', 'confirm-update','confirm-skip','mod-check']) {
      assert.equal((await fetch(origin + '/action', {method:'POST',headers,body})).status,409);
    }
    assert.equal(data.network.mode, 'system');
    assert.equal(data.languageMode, 'system');
    assert(['zh', 'en'].includes(data.language));
    for (const mode of ['en', 'zh', 'system']) {
      const switched = await fetch(origin + '/action', { method: 'POST', headers, body: 'lang-' + mode });
      const view = await switched.json();
      assert.equal(view.language, mode === 'system' ? data.language : mode);
      assert(view.noticeRequired);
    }
    assert.equal(data.version, require('../package.json').version);
    const ack = await fetch(origin + '/action', { method: 'POST', headers, body: 'notice-once' });
    assert.equal((await ack.json()).noticeRequired, false);
    for(const body of ['count-on','count-off']) assert.equal((await fetch(origin+'/action',{method:'POST',headers,body})).status,409);
    if (data.install) {
      const start = await fetch(origin + '/action', {method:'POST', headers, body:'mod-check'});
      assert.equal(start.status,200);
      let state = await start.json();
      while (state.checkingMods) {
        await new Promise(r => setTimeout(r,100));
        state = await (await fetch(origin+'/status',{headers})).json();
      }
      assert(state.modHealth?.game?.capacity && !state.modError);
      assert.equal(state.phase, data.phase);
      console.log('Portable mod diagnostics:', state.modHealth.mods?.count, 'folders');
    }
    const saved = await fetch(origin + '/network', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{"mode":"direct"}',
    });
    assert.equal((await saved.json()).network.mode, 'direct');
    const off = await fetch(origin + '/action', { method: 'POST', headers, body: 'quit' });
    assert(off.ok);
    if (child.exitCode === null) await once(child, 'exit');
    assert.equal(fs.readdirSync(dir).length, 2);
    const prefs=fs.readdirSync(path.join(dir,'ARK-Update-Assistant'));
    assert(prefs.includes('network-v1.json') && prefs.every(name=>['network-v1.json','download-count-v1.json'].includes(name)));
    // Relaunch the same portable EXE with an existing per-user language override.
    const selected = data.language === 'en' ? 'zh' : 'en';
    require('../src/profile').profile(dir).saveLanguage(selected);
    const restarted = spawn(exe, ['--no-browser'], {
      cwd: dir, env: { ...process.env, LOCALAPPDATA: dir }, windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const exit = once(restarted, 'exit');
    const deadline = setTimeout(() => restarted.kill(), 30000);
    try {
      const [line] = await once(restarted.stdout, 'data');
      const address = new URL(line.toString().match(/http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64}/)[0]);
      const auth = { 'X-ARK-Page': address.hash.slice(1), Origin: address.origin };
      let view;
      do {
        await new Promise((resolve) => setTimeout(resolve, 200));
        view = await (await fetch(address.origin + '/status', { headers: auth })).json();
      } while (view.busy);
      assert(!('enabled' in view.metrics));
      assert(!('queue' in view.metrics));
      assert.equal(view.language, selected);
      assert.equal(view.languageMode, selected);
      assert(view.noticeRequired && !view.saved);
      assert.equal(view.network.mode, 'direct');
      const quit = await fetch(address.origin + '/action', { method: 'POST', headers: auth, body: 'quit' });
      assert(quit.ok);
      assert.equal((await exit)[0], 0);
      console.log('Portable language restart OK:', data.language, '->', selected);
    } finally {
      clearTimeout(deadline);
      if (restarted.exitCode === null) restarted.kill();
      await exit;
    }
    assert.doesNotMatch(stderr, /DEP0005|poll response|start qr session response/i);
    const check=require('node:child_process').execFileSync(exe,['--check-writer'],{
      cwd:dir,windowsHide:true,env:{...process.env,LOCALAPPDATA:dir},encoding:'utf8',timeout:60000
    });
    assert.match(check,/Writer check OK/);
    console.log(check.trim());
    const home=path.join(dir,'ARK-Update-Assistant','Writer');
    const [tag]=fs.readdirSync(home);
    assert.match(tag,/^[a-f0-9]{24}$/);
    const binary=fs.readFileSync(path.join(home,tag,'ARK-Writer.exe'));
    assert.equal(require('node:crypto').hash('sha256',binary).slice(0,24),tag);
    console.log('Portable smoke test OK');
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill();
    if (stderr) console.log(stderr.slice(0, 320));
    if (child.exitCode !== null) fs.rmSync(dir, { recursive: true, force: true });
  }
}
test().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
