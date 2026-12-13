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
  const c = create(db);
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
    await page.waitForFunction(
      () => document.querySelector('#title').textContent !== '正在检测本机安装',
    );
    console.log('Local check:', await page.locator('#title').innerText());
    const notice = page.locator('#notice'),
      reading = page.locator('#reading'),
      hide = page.locator('#dismiss');
    await notice.waitFor();
    await notice.screenshot({ path: 'docs/notice.png' });
    assert(await hide.isDisabled());
    await page.keyboard.press('Escape');
    assert(await notice.isVisible());
    await reading.hover();
    await page.mouse.wheel(0, 95);
    await page.waitForFunction(() => document.querySelector('#reading').scrollTop > 0);
    assert(await hide.isDisabled());
    await page.mouse.wheel(0, 3200);
    await page.waitForFunction(() => !document.querySelector('#dismiss').disabled);
    await hide.click();
    await notice.waitFor({ state: 'hidden' });
    assert(db.dismissed());
    await page.locator('#review').click();
    await page.getByText('恢复每次显示').click();
    await notice.waitFor({ state: 'hidden' });
    assert(!db.dismissed());
    await page.locator('#demo').click();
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
    await page.locator('#review').click();
    assert(await hide.isDisabled());
    await reading.focus();
    await page.keyboard.press('End');
    await page.waitForFunction(() => !document.querySelector('#dismiss').disabled);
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
