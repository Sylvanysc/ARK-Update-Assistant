'use strict';
const fs = require('fs'),
  path = require('path'),
  assert = require('assert/strict');
const { packages } = require('../package-lock.json');
const { execFileSync } = require('child_process');
const license = 'dist/node-LICENSE.txt';
const source = 'https://raw.githubusercontent.com/nodejs/node/v' + process.versions.node + '/LICENSE';
execFileSync('curl.exe', ['-fsSL', '--retry', '3', source, '-o', license]);
const runtime = fs.readFileSync(license, 'utf8');
assert(runtime.includes('Copyright Node.js contributors'));
const notices = ['Node.js ' + process.version + '  ' + source + '\n\n' + runtime];
const mit = (author) =>
  'MIT License\n\nCopyright (c) ' +
  author +
  '\n\n' +
  'Permission is hereby granted, free of charge, to any person obtaining a copy\n' +
  'of this software and associated documentation files (the "Software"), to deal\n' +
  'in the Software without restriction, including without limitation the rights\n' +
  'to use, copy, modify, merge, publish, distribute, sublicense, and/or sell\n' +
  'copies of the Software, and to permit persons to whom the Software is\n' +
  'furnished to do so, subject to the following conditions:\n\n' +
  'The above copyright notice and this permission notice shall be included in all\n' +
  'copies or substantial portions of the Software.\n\n' +
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\n' +
  'IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\n' +
  'FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\n' +
  'AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\n' +
  'LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\n' +
  'OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\n' +
  'SOFTWARE.';
for (const [n, p] of Object.entries(packages)) {
  if (!n || p.dev) continue;
  const pkg = JSON.parse(fs.readFileSync(path.join(n, 'package.json'), 'utf8'));
  const texts = fs
    .readdirSync(n)
    .filter((s) => /^(licen[cs]e|copying|notice)/i.test(s))
    .map((s) => fs.readFileSync(path.join(n, s), 'utf8'));
  if (!texts.length) {
    assert.equal(p.license, 'MIT');
    const author = pkg.author.name || pkg.author.split(' <')[0];
    assert(author);
    texts.push(mit(author));
  }
  notices.push(pkg.name + ' ' + pkg.version + '\n\n' + texts.join('\n\n'));
}
notices.push('Microsoft.Web.WebView2 1.0.4402.50\n'+['LICENSE.txt','NOTICE.txt'].map(n=>fs.readFileSync(path.join('dist','panel',n),'utf8')).join('\n'));
fs.writeFileSync('dist/THIRD-PARTY-NOTICES.txt', notices.join('\n\n' + '='.repeat(72) + '\n\n'));
