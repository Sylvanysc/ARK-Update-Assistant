'use strict';
const { chromium } = require('playwright-core'),
  { open } = require('../src/main'),
  { create } = require('../src/controller');
const fs = require('fs'),
  assert = require('assert/strict');
(async () => {
  const c = create();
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
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(
      () => document.querySelector('#title').textContent !== '正在检测本机安装',
    );
    console.log('Local check:', await page.locator('#title').innerText());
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
    await page.locator('#filter').click();
    await page.locator('#filter').click();
    await page.setViewportSize({ width: 1280, height: 880 });
    await page.screenshot({ path: 'dist/local.png', fullPage: true });
    assert.deepEqual(errors, []);
    console.log('Browser test OK');
  } finally {
    await browser?.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
