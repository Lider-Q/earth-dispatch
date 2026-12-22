/* Local Chromium end-to-end checks. Live route injection is deliberately labeled synthetic. */
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const output = process.env.EARTH_TEST_OUTPUT || path.join(root, '.release', 'previews');
fs.mkdirSync(output, { recursive: true });

const child = spawn(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
                    ['-m', 'tooling.serve', '--port', '0'], { cwd: root, stdio: ['ignore','pipe','pipe'] });
let childLogs = '';
child.stderr.setEncoding('utf8').on('data', value => { childLogs += value; });

async function waitAddress() {
  return await new Promise((done, fail) => {
    let logs = '';
    const timeout = setTimeout(() => fail(new Error('preview server startup timed out ' + childLogs)), 8000);
    child.on('error', error => { clearTimeout(timeout); fail(error); });
    child.on('exit', code => { clearTimeout(timeout); fail(new Error('preview server exited: ' + code + ' / ' + childLogs)); });
    child.stdout.setEncoding('utf8').on('data', value => {
      logs += value;
      const url = logs.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
      if (url) { clearTimeout(timeout); done(url); }
    });
  });
}

async function inspect(browser, address) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1050 }, acceptDownloads: true, timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  const fatal = [];
  const outsideRequests = [];
  page.on('pageerror', error => fatal.push(String(error)));
  page.on('request', request => {
    if (!request.url().startsWith(address) && !request.url().startsWith('blob:')) outsideRequests.push(request.url());
  });
  await page.goto(address);
  await page.locator('#mode-banner').getByText('Demo', { exact:true }).waitFor();
  await page.screenshot({ path: path.join(output,'desktop-en.png') });
  await page.locator('#language-select').selectOption('zh-CN');
  await page.locator('#mode-banner').getByText('演示数据', { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('#world-map').getAttribute('data-terrain') === 'ready');
  assert.equal(await page.locator('#event-list .event-row').count(), 11);
  assert.ok(await page.locator('#map-markers [role=button]').count() > 2);
  await page.screenshot({ path: path.join(output, '01-desktop.png'), fullPage: true });
  console.log('PASS desktop: offline demo boots, globe renders, 11 event rows');

  await page.getByRole('button', { name: '科技', exact: true }).click();
  assert.equal(await page.locator('#event-list .event-row').count(), 2);
  await page.getByRole('button', { name: '全部主题', exact: true }).click();
  await page.locator('#search').fill('马赛');
  assert.equal(await page.locator('#event-list .event-row').count(), 1);
  await page.locator('#map-markers .marker').first().click();
  assert.match(await page.locator('#detail-title').textContent(), /接驳线路/);
  assert.match(await page.locator('#detail').getByRole('link').getAttribute('href'), /mode=demo&event=marseille-transit/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-button').click()]);
  await download.saveAs(path.join(output, 'smoke-export.csv'));
  const exported = fs.readFileSync(path.join(output, 'smoke-export.csv'), 'utf8');
  assert.ok(exported.includes('马赛'));
  assert.ok(!exported.includes('多伦多'));
  console.log('PASS desktop: category/search combined, pin updates detail, scoped CSV, share URL');

  await page.locator('#zoom-in').click();
  assert.equal(await page.locator('#map-camera').getAttribute('data-zoom'), '1.45');
  await page.locator('#zoom-reset').click();
  assert.equal(await page.locator('#map-camera').getAttribute('data-zoom'), '1');

  await page.locator('#search').fill('地点待确认');
  assert.equal(await page.locator('.marker').count(), 0);
  assert.equal(await page.locator('#event-list .event-row').count(), 1);
  assert.match(await page.locator('#detail').textContent(), /待确认/);
  await page.locator('#search').fill('');
  await page.locator('#period').selectOption('168');
  assert.equal(await page.locator('#event-list .event-row').count(), 12);
  console.log('PASS desktop: camera reset, unlocated events only in list, 7-day filter');

  await page.locator('#mode-select').selectOption('sample');
  await page.locator('#mode-banner').getByText('实源静态快照', { exact: true }).waitFor();
  assert.equal(await page.locator('#event-list .event-row').count(), 14);
  await page.getByRole('button', { name: '地震', exact: true }).click();
  assert.equal(await page.locator('#event-list .event-row').count(), 2);
  const sourceUrl = await page.locator('#detail .detail-links a').first().getAttribute('href');
  assert.match(sourceUrl, /^https:\/\/earthquake\.usgs\.gov\//);
  await page.screenshot({ path: path.join(output, '02-usgs-snapshot.png'), fullPage: true });
  await page.getByRole('button', { name: '自然事件', exact: true }).click();
  assert.equal(await page.locator('#event-list .event-row').count(), 12);
  assert.match(await page.locator('#detail').textContent(), /最近观测日期 UTC/);
  assert.match(await page.locator('#detail .detail-links a').first().getAttribute('href'), /^https:\/\/eonet\.gsfc\.nasa\.gov\//);
  console.log('PASS desktop: historical USGS and NASA EONET snapshots and observation labels');

  const original = JSON.parse(fs.readFileSync(path.join(root, 'site/data/demo.json'), 'utf8'));
  let scenario = 'ok';
  const now = Date.now();
  const a = now - 1800000;
  const fixture = { ...original, mode: 'live', generated_at: new Date(now).toISOString(),
                    sources: [{ id: 'fixture', label: 'Synthetic browser replay', status: 'ok',
                                last_checked_at: new Date(now).toISOString(), last_success_at: new Date(now).toISOString(),
                                stale_after_minutes: 15, retained: 1 }],
                    events: [{ ...original.events[0], occurred_at: new Date(a).toISOString(),
                               published_at: null, first_seen_at: new Date(a).toISOString() }] };
  await page.route('**/data/live.json', async route => {
    if (scenario === 'unreachable') return route.fulfill({ status: 503, body: 'synthetic unavailable' });
    const state = structuredClone(fixture);
    if (scenario === 'stale') {
      state.sources[0].last_success_at = new Date(now - 3600000).toISOString();
    } else if (scenario === 'revision') {
      state.events[0].magnitude = 6.1;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state) });
  });
  await page.locator('#mode-select').selectOption('live');
  await page.locator('#mode-banner').getByText('采集快照', { exact: true }).waitFor();
  assert.equal(await page.locator('#event-list .event-row').count(), 1);
  scenario = 'revision';
  await page.locator('#reload-button').click();
  await page.locator('#event-list').getByText(/M 6\.1/).waitFor();
  assert.equal(await page.locator('#event-list .event-row').count(), 1);
  scenario = 'stale';
  await page.locator('#reload-button').click();
  await page.locator('#mode-banner').getByText('采集状态异常', { exact: true }).waitFor();
  await page.locator('#source-panel summary').click();
  await page.locator('#source-list').getByText('数据已过期', { exact: true }).waitFor();
  scenario = 'unreachable';
  await page.locator('#reload-button').click();
  await page.locator('#mode-banner').getByText('读取失败', { exact: true }).waitFor();
  assert.equal(await page.locator('#event-list .event-row').count(), 1);
  assert.deepEqual(fatal, []);
  assert.deepEqual(outsideRequests, []);
  console.log('PASS browser synthetic replay: same-id revision, stale status, refresh failure preserves preceding data; zero outside requests');

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, timezoneId: 'Asia/Shanghai' });
  const phone = await mobile.newPage();
  await phone.goto(address);
  await phone.locator('#language-select').selectOption('ar');
  assert.equal(await phone.locator('html').getAttribute('dir'),'rtl');
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
  await phone.locator('#language-select').selectOption('zh-CN');
  await phone.locator('#mode-banner').getByText('演示数据', { exact: true }).waitFor();
  await phone.waitForFunction(() => document.querySelector('#world-map').getAttribute('data-terrain') === 'ready');
  const actualWidth = await phone.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.equal(actualWidth[0], actualWidth[1], 'no horizontal clipping or overflow on a 390px phone');
  await phone.screenshot({ path: path.join(output, '03-mobile.png'), fullPage: true });
  await phone.getByRole('button', { name: '地震', exact: true }).tap();
  assert.equal(await phone.locator('#event-list .event-row').count(), 1);
  await phone.locator('#event-list .event-row').first().tap();
  assert.match(await phone.locator('#detail-title').textContent(), /地震波/);
  await mobile.close();
  await context.close();
  console.log('PASS mobile: 390px layout has no horizontal overflow, tap filters and selected details work');
}

(async () => {
  let browser;
  try {
    const address = await waitAddress();
    const executablePath = process.env.PW_BROWSER_PATH || ['/usr/bin/chromium','/usr/bin/google-chrome'].find(fs.existsSync);
    browser = await chromium.launch({ headless: true, executablePath });
    await inspect(browser, address);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    const finished = once(child, 'exit').catch(() => {});
    if (child.exitCode === null && child.pid) {
      child.kill();
      await Promise.race([finished, new Promise(done => setTimeout(done, 750))]);
    }
  }
})();
