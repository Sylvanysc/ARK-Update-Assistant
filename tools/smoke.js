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
  fs.copyFileSync(path.resolve('dist/ARK-Update-Assistant.exe'), exe);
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
    for (const part of ['/', '/app.js', '/style.css', '/island.svg']) {
      const response = await fetch(origin + part);
      assert.equal(response.status, 200);
      assert((await response.text()).length > 1000);
    }
    let data;
    do {
      await new Promise((resolve) => setTimeout(resolve, 200));
      data = await (await fetch(origin + '/status', { headers })).json();
    } while (data.phase === 'scan');
    console.log('Standalone scan', data.phase, 'depots', data.install?.depots.length);
    assert(['current', 'ready', 'missing', 'blocked'].includes(data.phase));
    assert(data.noticeRequired && !data.saved);
    assert.equal(data.network.mode, 'system');
    assert.equal(data.version, require('../package.json').version);
    const ack = await fetch(origin + '/action', { method: 'POST', headers, body: 'notice-once' });
    assert.equal((await ack.json()).noticeRequired, false);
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
    assert.deepEqual(fs.readdirSync(path.join(dir, 'ARK-Update-Assistant')), ['network-v1.json']);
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
