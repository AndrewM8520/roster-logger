// The leopard version: from a made-up screenshot to a calendar of someone's shifts
import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { startBrowser } from './open-app.mjs';
import { DAY, NIGHT, OFF, openLeopard } from './open-leopard.mjs';
import { D, LONG_WARD, N } from '../make-screen.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
afterEach(() => browser.closePages());
after(() => browser.close());
const open = options => openLeopard(browser, options);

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
  assert.match(await page.innerText('#said'), /Saved\. 8 shifts, 18 January to 14 February\./);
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
  const sizes = [{ scale: 1.05 }, { scale: .85 }, { scale: .72 }, { type: 'jpeg', quality: 90 }, { type: 'jpeg', quality: 75 },
    { ward: LONG_WARD }, { ward: LONG_WARD, scale: 1.05 }, { ward: LONG_WARD, scale: .72 }, { ward: LONG_WARD, type: 'jpeg', quality: 75 }];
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

test('a ward’s name over the month, weeks with nothing on, and a holiday there are all fine', async () => {
  const { page, add, press, save, label } = await open();
  await add(await browser.screenshot({ ward: LONG_WARD, first: '2027-03-29', picked: '2027-03-31' }));
  assert.equal(await page.innerText('#roster-title'), '29 March to 25 April 2027');
  await press('Cancel');
  const file = await browser.screenshot({ ward: LONG_WARD, first: '2027-02-01', cells: ` | | | | | | |D 08:00 - 16:30|A 08:00 - 16:30| | | | | | | | | | | | | | | | | | | `, holidays: { '2027-02-23': 'Made Up Day' } });
  await add(file);
  assert.equal(await page.innerText('#roster-title'), '1 to 28 February 2027');
  assert.deepEqual((await page.locator('.question legend').allInnerTexts()).map(t => t.replace(/\s/g, ' ')), ['Day shift, 8 am to 4:30 pm', 'Education day, 8 am to 4:30 pm']);
  for (const question of await page.locator('.question').all()) await question.getByLabel('They’re right').check();
  await save();
  assert.equal((await label('2027-02-09')).replace(/\s/g, ' '), 'Tue 9 Feb, Education day, 8 am to 4:30 pm');
  // With all of the month covered, only the date is left, and March has the same day numbers
  await add(await browser.screenshot({ ward: `${LONG_WARD} 1A2B EAST`, first: '2027-02-01' }));
  assert.match(await page.innerText('.questions'), /This is for February 2027\s+The ward’s name covers the month/);
});

test('leave is read, over one day or several', async () => {
  const { page, add, save, label } = await open();
  await add(await browser.screenshot({ cells: `ANNUAL|${D}| |ANNUAL*2| |SICK 07:30 - 23:59| | |ANNUAL*6| | | | | ` }));
  assert.equal(await page.locator('.question').count(), 0);
  await save();
  assert.match(await page.innerText('#said'), /1 shift and 10 days of leave/);
  for (const date of ['18 Mon', '21 Thu', '22 Fri', '26 Tue', '28 Thu', '31 Sun']) assert.equal(await label(`2027-01-${date.slice(0, 2)}`), `${date.slice(3)} ${date.slice(0, 2)} Jan, Annual leave`);
  assert.deepEqual([await label('2027-01-23'), await label('2027-01-20'), await label('2027-01-25')], ['Sat 23 Jan, Sick leave', 'Wed 20 Jan, No shift', 'Mon 25 Jan, No shift']);
});

test('something too pale to be sure of is never a day off, even under something else', async () => {
  const { page, add } = await open();
  const pale = '#dbe9ff';   // close to the blue that holidays are written in
  await add(await browser.screenshot({ cells: `${D}|${D}| |DO& D 07:00 - 19:30| | | `, colours: { '2027-01-19': pale, '2027-01-21': ['', '#dff0d8'] } }));
  assert.deepEqual(await page.locator('.question legend').allInnerTexts(), ['I can’t read Tue 19 Jan', 'There are 2 things on Thu 21 Jan']);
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
  assert.deepEqual((await page.locator('.question legend').allInnerTexts()).map(t => t.replace(/\s/g, ' ').slice(0, 22)), ['“E, 1 pm to 9:30 pm” o', 'D, 7 am to 7:30 pm isn', 'There are 2 things on ']);
  assert.equal(await page.isDisabled('#go'), true);
});

test('a shift on a colour too pale to be sure of is asked about, not called a day off', async () => {
  const { page, add } = await open();
  await add(await browser.screenshot({ cells: `${D}|${D}| | | | | `, colours: { '2027-01-19': '#f6fbf5' } }));
  assert.deepEqual(await page.locator('.question legend').allInnerTexts(), ['I can’t read Tue 19 Jan']);
  assert.equal(await page.locator('.question .close-up').count(), 1);   // with a picture of the day
});

test('a day that was saved, and can’t be read on a newer screenshot, becomes a question mark', async () => {
  const { page, add, pick, save, label } = await open({ days: { '2027-01-18': DAY, '2027-01-19': DAY } });
  await add(await browser.screenshot({ cells: `${D}|${N}| | | | | `, holidays: { '2027-01-19': 'Made Up Public Holiday' } }));
  await pick('read-2027-01-19', 'I’ll fill it in later');
  assert.match((await page.innerText('.changes li')).replace(/\s+/g, ' '), /Fill this in later .*Was day shift, 7 am to 7:30 pm/);
  await save();
  assert.match(await page.innerText('#said'), /1 day still to fill in/);
  assert.equal(await label('2027-01-19'), 'Tue 19 Jan, Not sure yet');
});

test('what a code is gets remembered, and can be asked again', async () => {
  const { page, add, pick, save, press, label } = await open();
  const file = await browser.screenshot({ cells: `${D}|E 13:00 - 21:30| | | | | ` });
  await add(file);
  await page.check('[data-question^="code-E"] [value=shift]');
  await save();
  await add(file);
  assert.equal(await page.locator('.question').count(), 0);
  assert.match(await page.innerText('.notes'), /counts as a shift, because you said so before/);
  await press('Ask me again');
  assert.equal(await page.isDisabled('#go'), true);
  await pick('code-E', 'Not a shift');
  await save();
  assert.equal(await label('2027-01-19'), 'Tue 19 Jan, No shift');
});

test('pictures it can’t trust are refused with a reason, and nothing saved is touched', async () => {
  const { page, add, kept } = await open({ days: { '2026-12-26': DAY } });
  const before = await kept();
  const refused = async (file, words) => { await add(file); assert.match(await page.innerText('.problem'), words); assert.equal(await page.locator('.calendar').count(), 0); };
  await refused(await browser.screenshot({ scale: .5 }), /too small to read safely/);
  // In the middle of the last week, and exactly on the line above it
  for (const cutOff of [780, 732]) await refused(await browser.screenshot({ cutOff }), /can’t see the bottom of the calendar/);
  await refused(await browser.screenshot({ popUp: true }), /nothing open on top|can’t see the bottom/);
  await refused(await browser.screenshot({ title: 'My roster', picked: '' }), /can’t read the month/);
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
  assert.equal(await page.innerText('#changes-title'), '2 days change');
  const line = date => page.innerText(`li[data-date="${date}"]`).then(t => t.replace(/\s+/g, ' '));
  assert.match(await line('2027-01-19'), /Night shift .* Was day shift, 7 am to 7:30 pm .*Changed/);
  assert.match(await line('2027-01-20'), /No shift now Was day shift/);
  assert.equal(await page.isDisabled('#go'), true);
  await pick('mine-2027-01-18', 'Keep my change');
  await save();
  assert.deepEqual([await label('2027-01-18'), await label('2027-01-19'), await label('2027-01-20')], ['Mon 18 Jan, No shift', 'Tue 19 Jan, Night shift, 7 pm to 7:30 am', 'Wed 20 Jan, No shift starts, last night’s finishes at 7:30 am']);
});

test('what’s next is right through a night shift, and when the day changes', async () => {
  const days = { '2026-12-26': NIGHT, '2026-12-27': OFF, '2026-12-28': OFF, '2026-12-29': DAY, '2026-12-30': OFF };
  const { page, next } = await open({ days });
  const at = async time => { await page.clock.setSystemTime(new Date(time)); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); return next(); };
  assert.equal(await next(), 'Next shift Tonight, 7 pm Night shift, until 7:30 am');
  assert.equal(await at('2026-12-27T02:00:00+11:00'), 'On now Until 7:30 am Night shift, since 7 pm Then Tue 29 Dec, 7 am');
  assert.equal(await page.getAttribute('[aria-current=date]', 'id'), 'day-2026-12-27');
  assert.equal(await at('2026-12-27T08:00:00+11:00'), 'Next shift, in 2 days Tue 29 Dec, 7 am Day shift, until 7:30 pm');
  assert.equal(await at('2026-12-28T08:00:00+11:00'), 'Next shift Tomorrow, 7 am Day shift, until 7:30 pm');
  assert.equal(await at('2026-12-30T08:00:00+11:00'), 'Your roster No more shifts up to Wed 30 Dec, the last day saved');
  // After that nobody has said, so it can't say there's nothing on
  assert.equal(await at('2026-12-31T08:00:00+11:00'), 'Your roster has run out Add your next roster Saved up to Wed 30 Dec Today isn’t filled in');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#next')]);
  assert.equal(await chooser.element().getAttribute('id'), 'file');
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

test('a double tap on Delete everything doesn’t skip the question', async () => {
  const { page, kept, press } = await open({ days: { '2026-12-26': DAY } });
  await page.click('#settings');
  const button = page.getByRole('button', { name: 'Delete everything' });
  await button.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await button.boundingBox();
  await page.mouse.dblclick(x + width / 4, y + height / 2);   // where Delete is about to be
  assert.match(await page.innerText('.sure'), /Delete it all\?/);
  assert.equal(Object.keys((await kept()).data.days).length, 1);
  await press('Delete');   // once it's on
  await page.waitForSelector('#said');
  assert.equal(await kept(), null);
});

test('a night shift with am and pm the wrong way round is caught', async () => {
  const { page, press, label } = await open({ days: { '2026-12-26': OFF } });
  await page.click('#change');
  await page.check('#is-night');
  await page.fill('#start', '07:00'); await page.fill('#end', '19:30');
  await press('Save');
  assert.match(await page.innerText('#problem'), /Check am and pm/);
  await page.fill('#start', '19:00'); await page.fill('#end', '07:30');
  await press('Save');
  await page.waitForSelector('#change');
  assert.equal(await label('2026-12-26'), 'Sat 26 Dec, Night shift, 7 pm to 7:30 am');
});

test('the arrow keys move through the days, over the end of a month', async () => {
  const { page } = await open({ days: { '2026-12-26': DAY } });
  await page.focus('#day-2026-12-26');
  for (const key of ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowRight']) await page.keyboard.press(key);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'day-2027-01-03');
  assert.equal(await page.innerText('#month-title'), 'January 2027');
  assert.equal(await page.locator('.days [tabindex="0"]').count(), 1);
});
