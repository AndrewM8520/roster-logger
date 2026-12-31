// The leopard version: from a made-up screenshot to a calendar that stays on the phone
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { serve } from '../../scripts/serve.mjs';
import { startBrowser } from './open-app.mjs';
import { D, N } from '../make-screen.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
afterEach(() => browser.closePages());
after(() => browser.close());

const TIMES = ['D 07:00-19:30', 'N 19:00-07:30', 'D 10:00-14:00'];
const DAY = { kind: 'shift', code: 'D', shift: 'day', title: 'Day shift', times: { start: '07:00', end: '19:30' } };
const NIGHT = { kind: 'shift', code: 'N', shift: 'night', title: 'Night shift', times: { start: '19:00', end: '07:30' } };
const OFF = { kind: 'none', code: '' };
const CODE = '482913';

// The clock is stopped near Saturday 26 December 2026, 5:30 pm. days is what's already saved.
async function open({ days = {}, times = TIMES, ...options } = {}) {
  const app = await browser.open({ link: 'leopard.html', ward: null, ...options });
  const { page } = app;
  if (days) { await page.evaluate(data => localStorage.setItem('my-roster', JSON.stringify({ v: 1, data })), { days, times }); await page.reload(); await page.waitForSelector('#app[data-busy]'); }
  return {
    ...app,
    add: async file => { await page.setInputFiles('#file', file); await page.waitForSelector('#roster-title, #problem'); },
    save: async () => { await page.click('#go'); await page.waitForSelector('#said, #problem'); },
    kept: () => page.evaluate(() => JSON.parse(localStorage.getItem('my-roster'))),
    label: date => page.getAttribute(`#day-${date}`, 'aria-label'),
    press: name => page.getByRole('button', { name, exact: true }).click(),
    next: () => page.innerText('#headline').then(t => t.replace(/\s+/g, ' ').trim()),
  };
}
async function lockIt({ page, press }) {
  await page.click('#settings');
  await page.fill('#new-passcode', CODE); await page.fill('#again', CODE);
  await press('Turn the passcode on');
  await page.waitForSelector('#said');
}

// SAMPLE in make-screen.mjs
const SHIFTS = {
  '2027-01-18': 'D', '2027-01-19': 'D', '2027-01-23': 'N', '2027-01-24': 'N', '2027-01-27': 'D', '2027-01-28': 'D short', '2027-02-02': 'N', '2027-02-09': 'D',
};
const TEXT = { D: 'Day shift 7 am to 7:30 pm', N: 'Night shift 7 pm to 7:30 am', 'D short': 'Day shift 10 am to 2 pm' };
const list = page => page.$$eval('.shifts li', all => Object.fromEntries(all.map(li => [li.dataset.date, li.querySelector('.what').innerText.replace(/\s+/g, ' ')])));
const expected = Object.fromEntries(Object.entries(SHIFTS).map(([date, kind]) => [date, TEXT[kind]]));

test('a screenshot is read, checked and saved, and nothing leaves the phone', async () => {
  const { page, problems, contacted, add, save, label, next, kept } = await open({ days: null });
  assert.match(await page.innerText('#app'), /Add your first roster/);
  await add(await browser.screenshot());
  assert.deepEqual(await list(page), expected);
  assert.equal(await page.locator('.row-picture canvas').count(), 4);
  // Shift times are confirmed once, and remembered with the shifts
  assert.equal(await page.locator('.question').count(), 3);
  assert.equal(await page.isDisabled('#go'), true);
  for (const question of await page.locator('.question').all()) await question.getByLabel('They’re right').check();
  await save();
  assert.match(await page.innerText('#said'), /8 shifts saved, for 18 January to 14 February/);
  assert.equal(await page.innerText('#month-title'), 'January 2027');
  assert.equal(await label('2027-01-23'), 'Sat 23 Jan, Night shift, 7 pm to 7:30 am');
  assert.equal(await label('2027-01-20'), 'Wed 20 Jan, No shift');
  assert.equal(await label('2027-01-17'), 'Sun 17 Jan, no roster yet');
  assert.match(await next(), /Next one saved Mon 18 Jan, 7 am Day shift, until 7:30 pm Today isn’t filled in/);
  assert.equal(Object.keys((await kept()).data.days).length, 28);
  assert.deepEqual(problems, []);
  assert.deepEqual([...new Set(contacted.map(c => new URL(c.url).hostname))], ['localhost']);
  assert.ok(contacted.some(c => c.url.endsWith('eng.traineddata.gz')));
  assert.ok(contacted.every(c => !c.body));   // everything is only fetched
  await page.reload();
  await page.click('#later'); await page.click('#later');
  assert.equal(await label('2027-02-09'), 'Tue 9 Feb, Day shift, 7 am to 7:30 pm');
});

test('on any phone, or as a compressed copy, each day is right or asked about', async () => {
  const sizes = [{ scale: 1.05 }, { scale: .85 }, { scale: .72 }, { type: 'jpeg', quality: 90 }, { type: 'jpeg', quality: 75 }];
  const wrong = await Promise.all(sizes.map(async size => {
    const { page, add } = await open();
    const file = await browser.screenshot(size);
    await add(file);
    const shown = await list(page);
    const problems = await page.locator('.problem').allInnerTexts();
    const bad = Object.keys(expected).filter(date => shown[date] !== expected[date] && !/can’t read/.test(shown[date] ?? ''));
    if (!bad.length && !problems.length && Object.keys(shown).length === Object.keys(expected).length) return [];
    // CI keeps these, to see what another browser drew. They're made up, so there's nothing private in them.
    await mkdir('test-results', { recursive: true });
    await writeFile(`test-results/${JSON.stringify(size).replace(/\W+/g, '-')}-${file.name}`, file.buffer);
    return [{ size, problems, shown }];
  }));
  assert.deepEqual(wrong.flat(), []);
});

test('a day that can’t be read is asked about, and becomes a question mark if it’s left', async () => {
  const { page, add, pick, save, label, press } = await open();
  await add(await browser.screenshot({ holidays: { '2027-01-20': 'Made Up Day', '2027-01-23': 'Made Up Public Holiday' } }));
  assert.deepEqual(await page.locator('.question legend').allInnerTexts(), ['A holiday’s name covers part of Sat 23 Jan']);
  assert.equal(await page.isDisabled('#go'), true);
  await pick('read-2027-01-23', 'Something else');
  await save();
  assert.equal(await label('2027-01-23'), 'Sat 23 Jan, Not sure yet');   // not "No shift"
  await page.click('#day-2027-01-23');
  assert.match(await page.innerText('#day'), /wasn’t clear on your screenshot/);
  await page.click('#change');
  await page.check('#is-night');
  assert.deepEqual([await page.inputValue('#start'), await page.inputValue('#end')], ['19:00', '07:30']);
  await press('Save');
  await page.waitForSelector('#change');
  assert.equal(await label('2027-01-23'), 'Sat 23 Jan, Night shift, 7 pm to 7:30 am');
});

test('an unknown code, an odd colour and two things on one day all stop saving', async () => {
  const { page, add } = await open();
  await add(await browser.screenshot({ cells: `${D}|E 13:00 - 21:30| |${D}| | |${D}& DO| | | | | | | `, colours: { '2027-01-21': '#e0a0a0' } }));
  assert.deepEqual((await page.locator('.question legend').allInnerTexts()).map(t => t.slice(0, 22)), ['“E, 1 pm to 9:30 pm” o', 'D, 7 am to 7:30 pm isn', 'There are 2 things on ']);
  assert.equal(await page.isDisabled('#go'), true);
});

test('pictures it can’t trust are refused with a reason, and nothing saved is touched', async () => {
  const { page, add, kept } = await open({ days: { '2026-12-26': DAY } });
  const before = await kept();
  const refused = async (file, words) => { await add(file); assert.match(await page.innerText('.problem'), words); assert.equal(await page.locator('.calendar').count(), 0); };
  await refused(await browser.screenshot({ scale: .5 }), /too small to read safely/);
  await refused(await browser.screenshot({ cutOff: true }), /can’t see the bottom of the calendar/);
  await refused(await browser.screenshot({ title: 'My roster' }), /can’t read the month/);
  await refused(await browser.screenshot({ title: 'March 2027' }), /don’t fit the month/);
  await refused({ name: 'cat.png', mimeType: 'image/png', buffer: await page.screenshot() }, /can’t find the calendar/);
  await refused({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }, /can’t open that picture/);
  await refused({ name: 'roster.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-') }, /That’s a PDF/);
  assert.deepEqual(await kept(), before);
});

test('swaps made by hand are asked about, and changes to the roster are listed', async () => {
  const days = { '2027-01-18': { ...OFF, byHand: true }, '2027-01-19': DAY, '2027-01-20': DAY };
  const { page, add, pick, save, label } = await open({ days });
  await add(await browser.screenshot({ cells: `${D}|${N}| | | | | ` }));
  assert.match(await page.innerText('.questions'), /You changed Mon 18 Jan to: No shift\s+The screenshot has: Day shift/);
  const line = date => page.innerText(`li[data-date="${date}"]`).then(t => t.replace(/\s+/g, ' '));
  assert.match(await line('2027-01-19'), /Night shift .* Was day shift/);
  assert.match(await line('2027-01-20'), /Not on this roster .* Was day shift/);
  assert.equal(await page.isDisabled('#go'), true);
  await pick('mine-2027-01-18', 'Keep my change');
  await save();
  assert.deepEqual([await label('2027-01-18'), await label('2027-01-19'), await label('2027-01-20')], ['Mon 18 Jan, No shift', 'Tue 19 Jan, Night shift, 7 pm to 7:30 am', 'Wed 20 Jan, No shift']);
});

test('what’s next is right through a night shift, and when the day changes', async () => {
  const days = { '2026-12-26': NIGHT, '2026-12-27': OFF, '2026-12-28': OFF, '2026-12-29': DAY };
  const { page, next } = await open({ days });
  const at = async time => { await page.clock.setSystemTime(new Date(time)); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); return next(); };
  assert.equal(await next(), 'Next shift Tonight, 7 pm Night shift, until 7:30 am');
  assert.equal(await at('2026-12-27T02:00:00+11:00'), 'On now Until 7:30 am Night shift, since 7 pm');
  assert.equal(await page.getAttribute('[aria-current=date]', 'id'), 'day-2026-12-27');
  assert.equal(await at('2026-12-27T08:00:00+11:00'), 'Next shift, in 2 days Tue 29 Dec, 7 am Day shift, until 7:30 pm');
  assert.equal(await at('2026-12-28T08:00:00+11:00'), 'Next shift Tomorrow, 7 am Day shift, until 7:30 pm');
  assert.equal(await at('2026-12-30T08:00:00+11:00'), 'No more shifts in what you’ve added');
});

test('a day can be changed, checked for mistakes, and put back to not known', async () => {
  const { page, press, label, kept } = await open({ days: { '2026-12-26': DAY, '2026-12-27': DAY } });
  await page.click('#change');
  await page.check('#is-other');
  await page.fill('#start', '09:00'); await page.fill('#end', '09:00');
  await press('Save');
  assert.match(await page.innerText('#problem'), /same time/);
  await page.fill('#start', '22:00'); await page.fill('#end', '08:00');
  await press('Save');
  await page.waitForSelector('#change');
  assert.equal(await label('2026-12-26'), 'Sat 26 Dec, Shift, 10 pm to 8 am');
  assert.match(await page.innerText('#day'), /still going when the next day’s shift starts/);
  await page.click('#change');
  await page.check('#is-forget');
  await press('Save');
  await page.waitForSelector('#change');
  assert.equal(await label('2026-12-26'), 'Sat 26 Dec, no roster yet');
  assert.deepEqual(Object.keys((await kept()).data.days), ['2026-12-27']);
});

test('the arrow keys move through the days, over the end of a month', async () => {
  const { page } = await open({ days: { '2026-12-26': DAY } });
  await page.focus('#day-2026-12-26');
  for (const key of ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowRight']) await page.keyboard.press(key);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'day-2027-01-03');
  assert.equal(await page.innerText('#month-title'), 'January 2027');
  assert.equal(await page.locator('.days [tabindex="0"]').count(), 1);
});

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
  const enter = async code => { await page.fill('#passcode', code); await press('Open'); await page.waitForSelector('#problem, #month-title'); };
  await page.waitForSelector('#passcode');
  assert.doesNotMatch(await page.content(), /Night shift/);
  await enter('111111');
  assert.match(await page.innerText('#problem'), /isn’t the passcode/);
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
  await app.press('Open');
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
  for (let i = 0; i < 5; i++) { await page.fill('#passcode', '111111'); await press('Open'); await page.waitForSelector('#app[data-busy=""] #problem'); }
  assert.match(await page.innerText('#problem'), /Wait 1 minute/);
  await page.fill('#passcode', CODE); await press('Open');
  await page.waitForSelector('#app[data-busy=""] #problem');
  assert.equal(await page.locator('#month-title').count(), 0);
  await press('I’ve forgotten it');
  await press('Delete');
  await page.waitForSelector('#said');
  assert.equal(await page.evaluate(() => localStorage.getItem('my-roster')), null);
  assert.match(await page.innerText('#app'), /Add your first roster/);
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
    assert.match(await page.innerText('#headline'), /Tonight, 7 pm/);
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
