'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { profile } = require('../src/profile');
const { create } = require('../src/controller');
const { resolveLanguage } = require('../src/language');
const { translate } = require('../web/i18n');

test('display language uses Simplified Chinese for zh locales, English otherwise', () => {
  for (const locale of ['zh', 'zh-CN', 'zh-Hant-TW', 'ZH_HK']) {
    assert.equal(resolveLanguage('system', locale), 'zh');
    assert.equal(resolveLanguage('en', locale), 'en');
  }
  for (const locale of ['fr-FR', 'en-US', 'ja', 'zhx', '']) {
    assert.equal(resolveLanguage('system', locale), 'en');
    assert.equal(resolveLanguage('zh', locale), 'zh');
  }
});

test('preference survives restart, resets to system and stays separate from notice and session', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-lang-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = profile(dir);
  const c = create(db, 'ja-JP');
  assert.equal(c.state.language, 'en');
  assert.throws(() => c.action('lang-xx'));
  assert.throws(() => db.saveLanguage('../foo'));
  c.action('lang-zh');
  assert(c.state.noticeRequired && !db.dismissed() && !db.saved());
  const second = create(profile(dir), 'en-US');
  assert.equal(second.state.language, 'zh');
  second.state.busy = true;
  second.action('lang-en');
  assert(second.state.busy && second.state.noticeRequired);
  assert.equal(create(profile(dir), 'zh-CN').state.language, 'en');
  second.action('lang-system');
  assert.equal(create(profile(dir), 'zh-CN').state.language, 'zh');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'ARK-Update-Assistant')), []);
  fs.writeFileSync(path.join(dir, 'ARK-Update-Assistant', 'language-v1.txt'), 'xx');
  assert.equal(db.language(), 'system');
});

test('all static Chinese interface and engine labels have English translations', () => {
  const names = ['desktop', 'stash', 'chunk-http', 'steam-directory', 'online', 'layout', 'guard', 'plan', 'controller', 'engine', 'local', 'network', 'diagnostics', 'profile', 'connection', 'password', 'steam-directory', 'manifest-check'];
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const check = (s) => {
    if (s === '简体中文') return; // Language choices always use their own names.
    if (!/\p{Script=Han}/u.test(s)) return;
    assert.equal(translate(s, 'zh'), s);
    assert.doesNotMatch(translate(s, 'en'), /\p{Script=Han}/u, s);
  };
  for (const m of read('web/index.html').matchAll(/>([^<>]+)<|aria-label="([^"]+)"/g)) check(m[1] || m[2]);
  for (const file of ['web/app.js', ...names.map((name) => 'src/' + name + '.js')]) {
    for (const m of read(file).matchAll(/'([^'\r\n]*)'/g)) check(m[1].replaceAll('\\n', '\n'));
  }
  for (const s of [
    '内容库 1234 · 切换下载节点 2 / 5',
    '内容库 1234 的在线清单不匹配，请在 Steam 刷新更新',
    '本次网络 · 系统 · 自动配置脚本',
    '网络设置已保存 · 系统 · Windows 代理',
    '请在助手控制台输入 Steam 邮箱验证码。也可按 Steam 提示确认。',
    'Steam 手机令牌验证码，也可按 Steam 提示确认',
    '磁盘写入不完整 请勿启动游戏。重新检测并恢复，或使用 Steam 修复。',
  ]) check(s);
  assert.equal(translate('HTTP 403', 'en'), 'HTTP 403');
});
