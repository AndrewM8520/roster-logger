// The leopard version, from a made-up screenshot to the calendar
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { startBrowser } from './open-app.mjs';
import { fakeGoogle } from './fake-google.mjs';
import { D, N } from '../make-screen.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
afterEach(() => browser.closePages());
after(() => browser.close());

const TIMES = ['D 07:00-19:30', 'N 19:00-07:30', 'D 10:00-14:00'];
const open = options => browser.open({ link: 'leopard.html', times: TIMES, ...options });
// SAMPLE in make-screen.mjs
const SHIFTS = {
  '2027-01-18': 'D', '2027-01-19': 'D', '2027-01-23': 'N', '2027-01-24': 'N', '2027-01-27': 'D', '2027-01-28': 'D short', '2027-02-02': 'N', '2027-02-09': 'D',
};
const TEXT = { D: 'Day shift 7 am to 7:30 pm', N: 'Night shift 7 pm to 7:30 am', 'D short': 'Day shift 10 am to 2 pm' };
const list = page => page.$$eval('.shifts li', all => Object.fromEntries(all.map(li => [li.dataset.date, li.querySelector('.what').innerText.replace(/\s+/g, ' ')])));
const expected = Object.fromEntries(Object.entries(SHIFTS).map(([date, kind]) => [date, TEXT[kind]]));

test('a screenshot is read, saved and checked, and nothing but the shifts leaves the page', async () => {
  const { page, google, problems, contacted, chooseFile, connect, save } = await open();
  await page.fill('#location', 'Ward 1');
  await chooseFile(await browser.screenshot());
  assert.equal(await page.locator('.question').count(), 0);
  assert.deepEqual(await list(page), expected);
  assert.equal(await page.locator('.row-picture canvas').count(), 4);
  await connect(); await save();
  assert.match(await page.innerText('.result'), /Saved and checked/);
  assert.deepEqual(google.events().map(e => [e.summary, e.start.dateTime.slice(0, 16), e.end.dateTime.slice(0, 16), e.location]).at(5), ['Day shift', '2027-01-28T10:00', '2027-01-28T14:00', 'Ward 1']);
  assert.equal(google.events().length, 8);
  assert.deepEqual(problems, []);
  // Tesseract would get its parts from a public site if it weren't told not to
  assert.deepEqual([...new Set(contacted.map(c => new URL(c.url).hostname))].sort(), ['accounts.google.com', 'localhost', 'www.googleapis.com']);
  assert.ok(contacted.some(c => c.url.endsWith('eng.traineddata.gz')));
  assert.ok(contacted.every(c => !c.body.includes('100001')));   // the ward's number, from the top of the screenshot
});

test('on any phone, or as a compressed copy, each day is right or asked about', async () => {
  const sizes = [{ scale: 1.05 }, { scale: .85 }, { scale: .72 }, { type: 'jpeg', quality: 90 }, { type: 'jpeg', quality: 75 }];
  const wrong = await Promise.all(sizes.map(async size => {
    const { page, chooseFile } = await open();
    const file = await browser.screenshot(size);
    await chooseFile(file);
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

test('a holiday’s name over a shift means it’s asked about', async () => {
  const { page, chooseFile, pick, goOff, day } = await open();
  await chooseFile(await browser.screenshot({ holidays: { '2027-01-20': 'Made Up Day', '2027-01-23': 'Made Up Public Holiday' } }));
  assert.deepEqual(await page.locator('.question legend').allInnerTexts(), ['A holiday’s name covers part of Sat 23 Jan']);
  assert.equal(await goOff(), true);
  await pick('read-2027-01-23', 'N, 7 pm to 7:30 am');
  assert.match(await day('2027-01-23'), /Night shift 7 pm to 7:30 am/);
  assert.equal(await goOff(), false);
});

test('an unknown code, an odd colour and two things on one day all stop saving', async () => {
  const { page, chooseFile, goOff } = await open();
  await chooseFile(await browser.screenshot({ cells: `${D}|E 13:00 - 21:30| |${D}| | |${D}& DO| | | | | | | `, colours: { '2027-01-21': '#e0a0a0' } }));
  assert.deepEqual((await page.locator('.question legend').allInnerTexts()).map(t => t.slice(0, 22)), ['“E, 1 pm to 9:30 pm” o', 'D, 7 am to 7:30 pm isn', 'There are 2 things on ']);
  assert.equal(await goOff(), true);
});

test('shift times are confirmed the first time and remembered', async () => {
  const { page, chooseFile, pick, goOff } = await open({ times: [] });
  const file = await browser.screenshot({ cells: `${D}|${N}| | | | | ` });
  await chooseFile(file);
  assert.equal(await page.locator('.question').count(), 2);
  assert.match(await page.innerText('.jump'), /2 shifts/);
  await pick('times-D', 'They’re right'); await pick('times-N', 'They’re right');
  assert.equal(await goOff(), false);
  await chooseFile(file);
  assert.equal(await page.locator('.question').count(), 0);
});

test('pictures it can’t trust are refused with a reason', async () => {
  const { page, chooseFile } = await open();
  const refused = async (file, words) => { await chooseFile(file); assert.match(await page.innerText('.problem'), words); assert.equal(await page.locator('.calendar').count(), 0); };
  await refused(await browser.screenshot({ scale: .5 }), /too small to read safely/);
  await refused(await browser.screenshot({ cutOff: true }), /can’t see the bottom of the calendar/);
  await refused(await browser.screenshot({ title: 'My roster' }), /can’t read the month/);
  await refused(await browser.screenshot({ title: 'March 2027' }), /don’t fit the month/);
  await refused({ name: 'cat.png', mimeType: 'image/png', buffer: await page.screenshot() }, /can’t find the calendar/);
  await refused({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }, /can’t open that picture/);
  await refused({ name: 'roster.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-') }, /That’s a PDF/);
});

test('swaps made by hand are kept, like the other version', async () => {
  const google = fakeGoogle();
  const { page, chooseFile, connect, save } = await open({ google });
  const file = await browser.screenshot({ cells: `${D}|${N}| | | | | ` });
  await chooseFile(file); await connect(); await save();
  google.put({ ...google.events()[0], start: { dateTime: '2027-01-18T08:00:00+11:00' } });
  await page.click('text=Do another roster');
  await chooseFile(file); await connect();
  assert.match(await page.innerText('.questions'), /Your calendar has Day shift, Mon 18 Jan, 8 am to 7:30 pm/);
});

test('it has its own look, and doesn’t load the PDF reader', async () => {
  const [leopard, burgundy] = [await open(), await browser.open()];
  const band = ({ page }) => page.$eval('header', e => getComputedStyle(e).backgroundColor);
  assert.notEqual(await band(leopard), await band(burgundy));
  assert.equal(await leopard.page.locator('#name').count(), 0);
  await leopard.page.waitForLoadState('networkidle'); await burgundy.page.waitForLoadState('networkidle');
  assert.ok(!leopard.contacted.some(c => /pdf\.min/.test(c.url)));
  assert.ok(!burgundy.contacted.some(c => /tesseract/.test(c.url)));
});
