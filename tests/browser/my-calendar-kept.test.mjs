// The leopard version: how the calendar is kept on the phone, and kept private
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { serve } from '../../scripts/serve.mjs';
import { startBrowser } from './open-app.mjs';
import { CODE, NIGHT, lockIt, openLeopard } from './open-leopard.mjs';
import { D } from '../make-screen.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
afterEach(() => browser.closePages());
after(() => browser.close());
const open = options => openLeopard(browser, options);

test('with a passcode the shifts are encrypted, and it’s asked for on opening and after a minute away', async () => {
  const app = await open({ days: { '2026-12-26': NIGHT } });
  const { page, press, next, kept } = app;
  await page.click('#settings');
  for (const [first, second, words] of [['1234', '1234', /6 digits/], ['123456', '123456', /too easy/], ['777777', '777777', /too easy/], [CODE, '482914', /don’t match/]]) {
    await page.fill('#new-passcode', first); await page.fill('#again', second);
    await press('Turn the passcode on');
    await page.waitForSelector('#problem');
    assert.match(await page.innerText('#problem'), words);
  }
  await press('Back to my calendar');
  await lockIt(app);
  assert.deepEqual(Object.keys(await kept()).sort(), ['iv', 'locked', 'rounds', 'salt', 'v']);
  await page.reload();
  const enter = async code => { await page.fill('#passcode', code); await page.waitForSelector('#wrong:not(:empty), #month-title'); };   // the sixth digit opens it
  await page.waitForSelector('#passcode');
  assert.doesNotMatch(await page.content(), /Night shift/);
  await enter('111111');
  assert.match(await page.innerText('#wrong'), /isn’t the passcode/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'passcode');   // so a phone's keyboard stays up
  await enter(CODE);
  assert.match(await next(), /Tonight, 7 pm/);
  const away = async ms => {
    const hide = hidden => page.evaluate(h => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
    await hide(true);
    assert.equal(await page.isVisible('#app'), false);   // covered in the phone's list of open apps
    await page.clock.setSystemTime(new Date(await page.evaluate(() => Date.now()) + ms));
    await hide(false);
  };
  await away(30_000);
  assert.equal(await page.locator('#passcode').count(), 0);
  await away(61_000);
  assert.equal(await page.locator('#passcode').count(), 1);
  assert.doesNotMatch(await page.content(), /Night shift/);
});

test('a screenshot that’s half checked is still there after unlocking', async () => {
  const app = await open({ times: [] });
  await lockIt(app);
  await app.press('Back to my calendar');
  await app.add(await browser.screenshot({ cells: `${D}| | | | | | ` }));
  await app.pick('times-D', 'They’re right');
  await app.page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await app.page.clock.setSystemTime(new Date(await app.page.evaluate(() => Date.now()) + 300_000));
  await app.page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await app.page.fill('#passcode', CODE);
  await app.page.waitForSelector('#go:enabled');
  await app.save();
  assert.equal(await app.label('2027-01-18'), 'Mon 18 Jan, Day shift, 7 am to 7:30 pm');
});

test('five wrong passcodes means waiting, and a forgotten one means starting again', async () => {
  const app = await open({ days: { '2026-12-26': NIGHT } });
  const { page, press } = app;
  await lockIt(app);
  await page.reload();
  await page.waitForSelector('#passcode');
  const enter = async code => { await page.fill('#passcode', code); await page.waitForFunction(() => document.getElementById('wrong')?.textContent && !document.getElementById('passcode').value); };
  for (let i = 0; i < 5; i++) await enter('111111');
  assert.match(await page.innerText('#wrong'), /Wait 1 minute/);
  await enter(CODE);
  assert.equal(await page.locator('#month-title').count(), 0);
  await press('I’ve forgotten it');
  await press('Delete');
  await page.waitForSelector('#said');
  assert.equal(await page.evaluate(() => localStorage.getItem('my-roster')), null);
  assert.match(await page.innerText('#app'), /Add your first roster/);
});

test('deleting everything in another tab doesn’t leave this one open', async () => {
  const app = await open({ days: { '2026-12-26': NIGHT } });
  await lockIt(app);
  await app.press('Back to my calendar');
  const other = await app.page.context().newPage();
  await other.goto(app.page.url());
  await other.evaluate(() => localStorage.clear());
  await app.page.waitForSelector('.start h2');
  assert.doesNotMatch(await app.page.content(), /Night shift/);
});

test('a backup goes out as a file and comes back, locked or not', async () => {
  const app = await open({ days: { '2026-12-26': NIGHT } });
  const { page, press, label } = app;
  const backup = async () => { const [file] = await Promise.all([page.waitForEvent('download'), press('Save a backup')]); return { name: file.suggestedFilename(), mimeType: 'text/plain', buffer: await readFile(await file.path()) }; };
  await page.click('#settings');
  const plain = await backup();
  assert.equal(plain.name, 'roster-backup-2026-12-26.txt');
  await press('Back to my calendar');
  await lockIt(app);
  const locked = await backup();
  assert.doesNotMatch(String(locked.buffer), /Night/);
  await press('Delete everything'); await press('Delete');
  await page.waitForSelector('#said');

  await page.click('#settings');
  await page.setInputFiles('#backup', { name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('{"v":1}') });
  await page.waitForSelector('#problem');
  assert.match(await page.innerText('#problem'), /isn’t a backup/);
  await page.setInputFiles('#backup', locked);
  await page.fill('#backup-passcode', CODE); await press('Open it'); await press('Replace');
  await page.waitForSelector('#month-title');
  assert.equal(await label('2026-12-26'), 'Sat 26 Dec, Night shift, 7 pm to 7:30 am');
  assert.match(await page.innerText('#said'), /with its passcode on/);
  assert.ok((await app.kept()).locked);   // a locked backup doesn't quietly become an open calendar
  await page.click('#settings');
  await page.setInputFiles('#backup', plain);
  await press('Replace');
  await page.waitForSelector('#month-title');
  assert.equal(await label('2026-12-26'), 'Sat 26 Dec, Night shift, 7 pm to 7:30 am');
});

test('it opens without internet, once it’s been opened before', async () => {
  const server = await serve();
  const { page, problems } = await browser.open({ link: 'leopard.html', ward: null });
  await page.goto(`${server.url}leopard`);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
  await page.waitForFunction(() => caches.keys().then(names => names.some(n => n.startsWith('leopard-'))));
  await page.evaluate(days => localStorage.setItem('my-roster', JSON.stringify({ v: 1, data: { days, times: [] } })), { '2026-12-26': NIGHT });
  server.close();
  for (const path of ['leopard', 'leopard.html']) {
    await page.goto(server.url + path);
    await page.waitForSelector('#next');
    assert.match(await page.innerText('#headline'), /Tonight, 7\spm/);
    assert.equal(await page.$eval('.sticker.night', e => getComputedStyle(e).backgroundImage.includes('leopard')), true);
  }
  await page.setInputFiles('#file', await browser.screenshot({ cells: `${D}| | | | | | ` }));
  await page.waitForSelector('#problem');
  assert.match(await page.innerText('#problem'), /hasn’t loaded\. Check your connection/);
  assert.deepEqual(problems.filter(p => !/Failed to load|ERR_|Load failed/.test(p)), []);
  // Only this page is kept. The other version always comes from the site.
  assert.equal(await page.goto(`${server.url}index.html`).then(() => 'opened', () => 'not kept'), 'not kept');
});

test('on an iPhone it says to put it on the Home Screen first', async () => {
  const userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
  const { page } = await open({ userAgent, days: null });
  assert.equal(await page.locator('h2').first().innerText(), 'First, put it on your Home Screen');
  assert.equal(await page.locator('#file').count(), 0);   // what's added in Safari may not be in the app
  await page.click('text=Use it in Safari anyway');
  assert.equal(await page.locator('#file').count(), 1);
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.reload();
  await page.waitForSelector('h2');
  assert.equal(await page.locator('.install').count(), 0);
});

test('damaged data isn’t shown or written over', async () => {
  const { page, press } = await open();
  await page.evaluate(() => localStorage.setItem('my-roster', '{"v":1,"da'));
  await page.reload();
  await page.waitForSelector('.locked');
  assert.match(await page.innerText('#app'), /can’t be read/);
  assert.equal(await page.evaluate(() => localStorage.getItem('my-roster')), '{"v":1,"da');
  await press('Delete it'); await press('Delete');
  assert.match(await page.innerText('#app'), /Add your first roster/);
});

test('each version has its own look, and only loads what it needs', async () => {
  const [leopard, burgundy] = [await open({ days: null }), await browser.open()];
  const band = ({ page }) => page.$eval('header', e => getComputedStyle(e).backgroundColor);
  assert.notEqual(await band(leopard), await band(burgundy));
  await leopard.page.waitForLoadState('networkidle'); await burgundy.page.waitForLoadState('networkidle');
  assert.ok(!leopard.contacted.some(c => /pdf\.min|google/.test(c.url)));
  assert.ok(!burgundy.contacted.some(c => /tesseract|my-calendar|leopard/.test(c.url)));
});
