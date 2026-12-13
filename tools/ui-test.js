'use strict';
const { chromium } = require('playwright-core'),
  { open } = require('../src/main'),
  { create } = require('../src/controller');
const fs = require('fs'),
  assert = require('assert/strict');
(async () => {
  const path = require('node:path'),
    os = require('node:os');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-ui-'));
  const db = require('../src/profile').profile(base);
  const c = create(db, 'zh-CN');
  fs.mkdirSync('dist', { recursive: true });
  c.action('scan');
  const { url, server } = await open(c);
  const exe =
    process.env.BROWSER_EXE ||
    [
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ].find((x) => fs.existsSync(x));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: exe, headless: true });
    const page = await browser.newPage({ viewport: { width: 1360, height: 990 } });
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForSelector('#notice[open]');
    assert.equal(await page.locator('#noticeLanguage').inputValue(), 'system');
    await page.locator('#noticeLanguage').selectOption('en');
    await page.locator('html[lang="en"]').waitFor();
    assert.equal(await page.title(), 'ARK Update Assistant');
    assert(await page.locator('#understood').isDisabled());
    await page.locator('#reading').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await page.waitForSelector('#understood:enabled');
    await page.locator('#noticeLanguage').selectOption('zh');
    await page.locator('html[lang="zh-CN"]').waitFor();
    assert(await page.locator('#understood').isDisabled());
    assert.equal(await page.locator('#reading').evaluate((el) => el.scrollTop), 0);
    await page.locator('#noticeLanguage').selectOption('system');
    await page.waitForFunction(() => document.getElementById('language').value === 'system');
    assert.equal(db.language(), 'system');
    await page.waitForFunction(
      () => document.querySelector('#title').textContent !== '正在检测本机安装',
    );
    console.log('Local check:', await page.locator('#title').innerText());
    const notice = page.locator('#notice'),
      reading = page.locator('#reading'),
      hide = page.locator('#dismiss');
    await notice.waitFor();
    await notice.screenshot({ path: 'docs/notice.png' });
    const understood = page.locator('#understood');
    assert(await understood.isDisabled());
    assert(await hide.isDisabled());
    for (const target of [understood, hide]) {
      const box = await target.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    assert.equal(await page.locator('#readHint').textContent(), '你确定你看完了？');
    assert((await notice.isVisible()) && c.state.noticeRequired && !db.dismissed());
    await notice.screenshot({ path: 'docs/notice-locked.png' });
    await page.keyboard.press('Escape');
    assert(await notice.isVisible());
    await reading.hover();
    await page.mouse.wheel(0, 95);
    await page.waitForFunction(() => document.querySelector('#reading').scrollTop > 0);
    assert(await hide.isDisabled());
    assert(await understood.isDisabled());
    await page.mouse.wheel(0, 3200);
    await page.waitForFunction(() => !document.querySelector('#dismiss').disabled);
    assert(await understood.isEnabled());
    await notice.screenshot({ path: 'docs/notice-read.png' });
    await hide.click();
    await notice.waitFor({ state: 'hidden' });
    assert(db.dismissed());
    await page.locator('#review').click();
    await page.getByText('恢复每次显示').click();
    await notice.waitFor({ state: 'hidden' });
    assert(!db.dismissed());
    const settings = page.locator('#network');
    await settings.click();
    assert.equal(await page.getByText('跟随系统', { exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByText('手动指定', { exact: true }).click();
    await page.locator('#proxyAddress').fill('http://user:pass@example.invalid');
    await page.getByText('保存网络设置').click();
    await page.locator('.proxyError').waitFor({ state: 'visible' });
    assert.equal(db.network().mode, 'system');
    await page.locator('#proxyAddress').fill('http://127.0.0.1:7890');
    await page.getByText('保存网络设置').click();
    await page.locator('#modal').waitFor({ state: 'hidden' });
    assert.equal(db.network().mode, 'manual');
    await settings.click();
    await page.locator('#modal').screenshot({ path: 'docs/network.png' });
    for (const [label, mode] of [
      ['直连', 'direct'],
      ['跟随系统', 'system'],
    ]) {
      await page.locator('.methods').getByText(label, { exact: true }).click();
      await page.getByText('保存网络设置').click();
      await page.locator('#modal').waitFor({ state: 'hidden' });
      assert.equal(db.network().mode, mode);
      if (mode === 'direct') await settings.click();
    }
    const actions = [];
    const track = (req) => {
      if (req.method() === 'POST' || !req.url().startsWith(new URL(url).origin + '/'))
        actions.push(req.method());
    };
    page.on('request', track);
    await page.locator('#demo').click();
    assert.equal(await page.locator('#title').innerText(), '有可用更新');
    await page.screenshot({ path: 'docs/update-ready.png', fullPage: true });
    await page.locator('#main').click();
    assert(await page.locator('#content .cta').isDisabled());
    await page.getByText('账号密码', { exact: true }).click();
    assert(await page.getByText('前往控制台登录').isDisabled());
    assert.equal(await page.locator('#content input:not([type=checkbox])').count(), 0);
    await page.locator('#content input').last().check();
    await page.getByText('前往控制台登录').click();
    await page.getByText('模拟登录成功').waitFor();
    await page.locator('#close').click();
    await page.locator('#main').click();
    await page.locator('#content input').last().check();
    await page.locator('#content .cta').click();
    await page.locator('.qrGuide').waitFor();
    assert.equal(await page.locator('.qrCode img').count(), 0);
    assert.equal(
      await page.locator('.scanWhy').evaluate((el) => getComputedStyle(el).color),
      'rgb(173, 40, 36)',
    );
    await page.locator('#modal').screenshot({ path: 'docs/qr-preview.png' });
    await page.getByText('取消登录', { exact: true }).click();
    await page.locator('#previewQr').click();
    await page.setViewportSize({ width: 390, height: 840 });
    assert(await page.locator('#content').evaluate((el) => el.scrollWidth <= el.clientWidth));
    await page.locator('#modal').screenshot({ path: 'dist/qr-mobile.png' });
    await page.setViewportSize({ width: 1360, height: 990 });
    await page.getByText('模拟扫码成功').click();
    await page.getByText('暂停演示').click();
    await page.waitForSelector('#banner:visible');
    assert.equal(await page.locator('#depots tr').count(), 4);
    await page.screenshot({ path: 'docs/preview.png', fullPage: true });
    await page.locator('#logs').click();
    await page.locator('#close').click();
    await page.locator('#help').click();
    await page.locator('#close').click();
    await page.setViewportSize({ width: 390, height: 840 });
    await page.screenshot({ path: 'dist/mobile.png', fullPage: true });
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await page.locator('#leave').click();
    page.off('request', track);
    assert.deepEqual(actions, []);
    await page.locator('#review').click();
    assert(await hide.isDisabled());
    assert(await understood.isDisabled());
    await reading.focus();
    await page.keyboard.press('End');
    await page.waitForFunction(() => !document.querySelector('#dismiss').disabled);
    assert(await understood.isEnabled());
    assert(await notice.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await page.locator('#understood').click();
    await notice.waitFor({ state: 'hidden' });
    assert(!db.dismissed());
    await page.locator('#filter').click();
    await page.locator('#filter').click();
    await page.setViewportSize({ width: 1280, height: 880 });
    await page.screenshot({ path: 'dist/local.png', fullPage: true });
    // Exercise only the confirmation screen. The controller has no update plan.
    c.state.phase = 'ready';
    await page.getByText('授权并更新', { exact: true }).click();
    assert(!(await page.locator('#remember').isChecked()));
    await page.locator('#remember').check();
    assert(await page.locator('#content .cta').isDisabled());
    await page.getByText('账号密码', { exact: true }).click();
    await page.locator('#modal').screenshot({ path: 'docs/account-login.png' });
    await page.locator('#close').click();
    db.save('ui-test-fixture');
    c.state.saved = true;
    await page.getByText('开始更新', { exact: true }).click();
    assert(await page.getByText('自动登录并更新').isDisabled());
    await page.locator('#close').click();
    await page.locator('#forget').click();
    await page.getByText('确认删除').click();
    await page.locator('#forget').waitFor({ state: 'hidden' });
    assert(!db.saved());
    // Render the non-demo branch using an inert test image and no login session.
    c.state.phase = 'auth';
    c.state.qr = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
    await page.locator('.qrCode img').waitFor();
    assert.equal(await page.locator('.qrActions button').count(), 1);
    assert.equal(await page.locator('.qrCode canvas').count(), 0);
    assert((await page.locator('.scanWhy').innerText()).includes('登录你的 Steam 账号'));
    c.state.qr = null;
    await page.locator('#modal').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.qrCode img').count(), 0);
    c.state.phase = 'error';
    c.state.diagnostic = { code: 'HTTP 304', stage: '下载数据' };
    c.state.message = 'private-test-data';
    await page.locator('#reportError').click();
    const issue = new URL(await page.locator('.issueLink').getAttribute('href'));
    assert.equal(
      issue.origin + issue.pathname,
      'https://github.com/Sylvanysc/ARK-Update-Assistant/issues/new',
    );
    assert(issue.searchParams.get('body').includes('HTTP 304'));
    assert(!issue.href.includes('private-test-data') && !issue.href.includes(url.split('#')[1]));
    await page.locator('#modal').screenshot({ path: 'docs/feedback.png' });
    await page.locator('#close').click();
    await page.locator('#feedback').click();
    await page.locator('.issueLink').waitFor();
    await page.locator('#close').click();
    await page.locator('#language').selectOption('en');
    await page.waitForSelector('html[lang="en"]');
    assert.equal(db.language(), 'en');
    await page.reload();
    await page.waitForSelector('html[lang="en"]');
    assert.equal(await page.locator('#language').inputValue(), 'en');
    assert(!c.state.noticeRequired);
    await page.locator('#review').click();
    const english = async (where = 'body') => {
      const visible = await page.locator(where).innerText();
      assert.doesNotMatch(visible.replaceAll('简体中文', ''), /\p{Script=Han}/u);
    };
    await page.waitForSelector('#notice[open]');
    await english('#notice');
    await notice.screenshot({ path: 'dist/notice-en.png' });
    await page.setViewportSize({ width: 375, height: 760 });
    assert(await notice.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await reading.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await page.waitForSelector('#understood:enabled');
    await understood.click();
    await notice.waitFor({ state: 'hidden' });
    await page.locator('#reportError').click();
    await english('#modal');
    const englishIssue = new URL(await page.locator('.issueLink').getAttribute('href'));
    assert(englishIssue.searchParams.get('body').includes('Steps to reproduce'));
    assert(englishIssue.searchParams.get('title').includes('Download · HTTP 304'));
    assert(!englishIssue.href.includes('private-test-data'));
    await page.locator('#close').click();
    await settings.click();
    await page.getByRole('button', { name: 'Manual', exact: true }).click();
    await english('#modal');
    await page.locator('#close').click();
    await page.locator('#demo').click();
    await english();
    assert.equal(await page.locator('#title').innerText(), 'Update available');
    for (const width of [360, 390, 640, 768, 1024, 1360]) {
      await page.setViewportSize({ width, height: 960 });
      assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth), 'Overflow at ' + width);
      if (width === 390) await page.screenshot({ path: 'dist/mobile-en.png', fullPage: true });
    }
    await page.screenshot({ path: 'docs/preview-en.png', fullPage: true });
    await page.locator('#main').click();
    await page.getByText('Account and password', { exact: true }).click();
    await english('#modal');
    assert(await page.locator('#content .cta').isDisabled());
    await page.locator('#close').click();
    await page.locator('#previewQr').click();
    await english('#modal');
    assert.equal(await page.locator('.qrCode img').count(), 0);
    await page.getByText('Simulate approval').click();
    await page.getByText('Pause demo', { exact: true }).click();
    const progress = () => page.locator('#bars progress').first().evaluate((el) => el.value);
    const paused = await progress();
    assert(paused > 0);
    await page.locator('#language').selectOption('system');
    await page.getByText('继续演示', { exact: true }).waitFor();
    assert.equal(await progress(), paused);
    await page.locator('#language').selectOption('en');
    await page.getByText('Resume demo', { exact: true }).waitFor();
    assert.equal(await progress(), paused);
    await page.locator('#logs').click();
    await english('#modal');
    await page.locator('#close').click();
    await page.locator('#help').click();
    await english('#modal');
    await page.locator('#close').click();
    await page.locator('#leave').click();
    await english();
    const fresh = await open(create(require('../src/profile').profile(path.join(base, 'fresh')), 'en-US'));
    try {
      const other = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 800 } });
      await other.goto(fresh.url);
      await other.waitForSelector('#notice[open]', { timeout: 6500 });
      assert.equal(await other.locator('#noticeLanguage').inputValue(), 'system');
      assert.equal(await other.locator('html').getAttribute('lang'), 'en');
      assert(await other.locator('#understood').isDisabled());
      assert(await other.locator('#dismiss').isDisabled());
      await other.close();
    } finally {
      fresh.server.close();
    }
    assert.deepEqual(errors, []);
    console.log('Browser test OK');
  } finally {
    await browser?.close();
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
