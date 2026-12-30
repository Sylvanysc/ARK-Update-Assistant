'use strict';
require('./quiet');
const http = require('node:http'),
  crypto = require('node:crypto'),
  fs = require('node:fs'),
  path = require('node:path');
const { spawn } = require('node:child_process');
const { system } = require('./local');
const { create } = require('./controller');
const sea = require('node:sea');
const resources = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/i18n.js': ['i18n.js', 'text/javascript; charset=utf-8'],
  '/terminal': ['terminal.html', 'text/html; charset=utf-8'],
  '/terminal.js': ['terminal.js', 'text/javascript; charset=utf-8'],
  '/terminal.css': ['terminal.css', 'text/css; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/themes.js': ['themes.js', 'text/javascript; charset=utf-8'],
  '/themes.css': ['themes.css', 'text/css; charset=utf-8'],
  '/scorched.png': ['scorched.png', 'image/png'],
  '/island.svg': ['island.svg', 'image/svg+xml'],
};
function open(controller) {
  const nonce = crypto.randomBytes(32).toString('hex');
  let origin,
    last = Date.now();
  const server = http.createServer(async (req, res) => {
    const reply = (code, mime, body) => {
      res.writeHead(code, {
        'content-type': mime,
        'cache-control': 'no-store',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      });
      res.end(body);
    };
    const deny = () => reply(403, 'text/plain', 'Forbidden');
    try {
      if (!origin || 'http://' + req.headers.host !== origin) return deny();
      if (req.method === 'GET' && Object.hasOwn(resources, req.url)) {
        const [file, mime] = resources[req.url];
        return reply(
          200,
          mime,
          sea.isSea()
            ? file.endsWith('.png') ? Buffer.from(sea.getAsset(file)) : sea.getAsset(file, 'utf8')
            : fs.readFileSync(path.join(__dirname, '../web', file)),
        );
      }
      if (req.headers['x-ark-page'] !== nonce) return deny();
      if (req.url === '/appearance') {
        if (req.method === 'GET') return reply(200, 'application/json', JSON.stringify(controller.appearance()));
        if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') return deny();
        const chunks=[];
        let size=0;
        for await (const chunk of req) {
          if ((size+=chunk.length)>17*1024**2) return deny();
          chunks.push(chunk);
        }
        controller.saveAppearance(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        return reply(200,'application/json','{}');
      }
      if (req.method === 'GET' && req.url === '/progress') {
        const { phase, done, totals, speed, trace, paused, language } = controller.state;
        return reply(200, 'application/json', JSON.stringify({ phase, done, totals, speed, trace, paused, language }));
      }
      if (req.method === 'POST' && req.url === '/network' && req.headers.origin === origin) {
        if (req.headers['content-type'] !== 'application/json') return deny();
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 1024) return deny();
        }
        controller.configure(JSON.parse(body));
      } else if (req.method === 'POST' && req.url === '/action' && req.headers.origin === origin) {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 16) return deny();
        }
        if (body === 'quit' && !controller.state.busy) {
          reply(200, 'application/json', '{}');
          server.close();
          return;
        }
        controller.action(body);
      } else if (req.method !== 'GET' || req.url !== '/status') return deny();
      last = Date.now();
      reply(200, 'application/json', JSON.stringify(controller.state));
    } catch {
      reply(409, 'application/json', '{}');
    }
  });
  const timer = setInterval(() => {
    if (controller.state.busy) last = Date.now();
    else if (Date.now() - last > 120000) server.close();
  }, 10000);
  timer.unref();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      origin = 'http://127.0.0.1:' + server.address().port;
      resolve({ server, url: origin + '/#' + nonce, origin });
    });
  });
}
function command(line,state) {
  if (state.phase === 'auth') return null;
  const key = line.trim().toLowerCase();
  if (key === 'q' && !state.busy) return 'quit';
  return key === 'r' ? 'reopen' : key === 's' ? 'status' : null;
}
async function start() {
  if(process.argv.includes('--check-writer')){
    try{
      await require('./writer-check').checkWriter();
      console.log('Writer check OK');
    }catch(e){
      console.error('Writer check failed',e.code||'ARK-4005');
      process.exitCode=1;
    }
    return;
  }
  const profile = require('./profile').profile();
  const c = create(profile,undefined,require('./metrics').counter(profile));
  const timer=setInterval(c.syncMetrics,2500);
  timer.unref();
  const { server, url } = await open(c);
  server.on('close', () => process.exit(0));
  c.action('scan');
  console.log(
    (c.state.language === 'zh'
      ? 'ARK 更新助手  |  Windows x64\n更新期间请保持窗口开启。请勿分享本机链接。\n'
      : 'ARK Update Assistant  |  Windows x64\nKeep this window open during updates. Do not share the local link.\n') +
      (process.argv.includes('--no-browser') ? url : ''),
  );
  const manual = () => console.log((c.state.language==='zh'
    ? '如果浏览器没有打开，请复制以下地址至浏览器。仅限本机使用，请勿分享。\n'
    : 'If the browser did not open, copy this private local address into it. Do not share it.\n')+url);
  const reopen = () => {
    const browser = spawn(system('rundll32'), ['url.dll,FileProtocolHandler', url], {
      windowsHide: true,
      stdio: 'ignore',
    });
    browser.on('error',()=>{});
    browser.unref();
    manual();
  };
  let panel;
  if (!process.argv.includes('--no-browser')) {
    if (process.argv.includes('--browser')) reopen();
    else panel=require('./panel').launch({url,server,controller:c,browser:reopen,manual});
  }
  if (process.stdin.isTTY && process.stdout.isTTY) {
    console.log(c.state.language === 'zh'
      ? '输入字母并回车  [R] 打开面板  [S] 任务状态  [Q] 空闲时退出  ·  登录时暂停快捷键'
      : 'Press Enter after [R] Reopen  [S] Status  [Q] Quit when idle  ·  Disabled during sign-in');
    const handle = data => {
      const cmd = command(data.toString(),c.state);
      if (cmd === 'reopen') reopen();
      if (cmd === 'quit') server.close();
      if (cmd === 'status') console.log(c.state.phase, c.state.paused ? '||' : '',
        require('../web/i18n').translate(c.state.message,c.state.language));
    };
    // Only the password prompt owns stdin while authorizing.
    c.onAuth = (active,password) => {
      if(!active || password)panel?.auth(active);
      if (active) { process.stdin.off('data',handle); process.stdin.pause(); }
      else if (!process.stdin.listeners('data').includes(handle)) {
        process.stdin.on('data',handle);
        process.stdin.resume();
      }
    };
    c.onAuth(false);
  }
  process.on('SIGINT', () => {
    if (!c.state.busy) server.close();
    else console.log(c.state.language === 'zh' ? '更新进行中，请在本机页面操作。' : 'Update in progress. Use the local dashboard.');
  });
}
if (sea.isSea() || require.main === module)
  start().catch(() => {
    console.error('无法启动本机界面。 / Local dashboard could not start.');
    process.exitCode = 1;
  });
module.exports = { open, command };
