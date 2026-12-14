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
            ? sea.getAsset(file, 'utf8')
            : fs.readFileSync(path.join(__dirname, '../web', file)),
        );
      }
      if (req.headers['x-ark-page'] !== nonce) return deny();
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
async function start() {
  const c = create();
  const { server, url } = await open(c);
  server.on('close', () => process.exit(0));
  c.action('scan');
  console.log(
    (c.state.language === 'zh'
      ? 'ARK 更新助手  |  Windows x64\n更新期间请保持窗口开启。请勿分享本机链接。\n'
      : 'ARK Update Assistant  |  Windows x64\nKeep this window open during updates. Do not share the local link.\n') +
      (process.argv.includes('--no-browser') ? url : ''),
  );
  if (!process.argv.includes('--no-browser'))
    spawn(system('rundll32'), ['url.dll,FileProtocolHandler', url], {
      windowsHide: true,
      stdio: 'ignore',
    }).unref();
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
module.exports = { open };
