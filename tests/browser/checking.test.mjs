import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './open-app.mjs';
import { fakeGoogle } from './fake-google.mjs';
import { cellsFrom } from '../make-roster.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
afterEach(() => browser.closePages());
after(() => browser.close());

test('an unknown abbreviation is flagged and stops saving until it’s answered', async () => {
  const { page, google, choose, pick, goOff, day, cells } = await browser.open();
  await choose({ cells: cellsFrom('D|D?| | |D|D| | | | |N|N|N| '), mine: { hours: '84' } });
  assert.match(await page.innerText('.questions'), /1 thing[\s\S]*“D\?” on Tue 19 Jan[\s\S]*don’t know this abbreviation/);
  assert.match(await day('2027-01-19'), /Not sure what D\? is/);
  assert.equal((await cells())[1], '19 unknown D?');
  assert.equal(await page.innerText('#shifts-title'), 'What I read');
  assert.equal(await goOff(), true);
  await pick('code-2027-01-19', 'ICU Day');
  assert.match(await day('2027-01-19'), /ICU Day 7 am to 7:30 pm/);
  assert.equal((await cells())[1], '19 day D?');
  assert.equal(await page.innerText('#shifts-title'), 'Ready to save');
  assert.equal(await goOff(), false);
  assert.equal(google.requests.length, 0);
});

test('a total that doesn’t add up has to be ticked off, and can be unticked', async () => {
  const { page, choose, pick, goOff } = await browser.open();
  await choose({ mine: { hours: '60' } });
  assert.match(await page.innerText('.questions'), /72, but the roster says 60/);
  assert.equal(await goOff(), true);
  await pick('hours', 'checked it');
  assert.equal(await goOff(), false);
  await page.locator('[data-question=hours] input').uncheck();
  assert.equal(await goOff(), true);
});

test('a mistyped name shows the nearest names and never picks one', async () => {
  const { page, choose } = await browser.open();
  await choose({ name: 'WATTLE J.' });
  assert.equal(await page.locator('.calendar').count(), 0);
  assert.match(await page.innerText('.problem'), /isn’t on this roster/);
  await page.click('.problem button');
  await page.waitForSelector('.calendar');
  assert.match(await page.innerText('.chosen'), /WATTLE K\./);
});

test('files that aren’t a roster get a plain explanation', async () => {
  const { page, choose } = await browser.open();
  await choose({ pdf: Buffer.from('not a pdf') });
  assert.match(await page.innerText('.problem'), /can’t open that file/);
  await choose({ change: { noHeader: [1, 2, 3] } });
  assert.match(await page.innerText('.problem'), /doesn’t look like a roster/);
  await choose();
  assert.equal(await page.locator('.problem').count(), 0);
});

test('not giving Google access saves nothing and says so', async () => {
  for (const [signIn, words] of [['closed', /closed before it finished/], ['denied', /didn’t give access/], ['partial', /needs both permissions/]]) {
    const google = fakeGoogle();
    google.signIn = signIn;
    const { page, choose, connect } = await browser.open({ google });
    await choose(); await connect();
    assert.match(await page.innerText('.problem'), words);
    assert.equal(google.requests.length, 0);
  }
});

test('the fortnight shows each code under its own date, with the right cat', async () => {
  const { page, choose, cells } = await browser.open();
  await choose({ cells: cellsFrom('DR|D^|R| |N|N^|NR|AL|ADO|off|SND| | |D'), mine: { hours: '108' } });
  assert.deepEqual(await cells(), ['18 day DR', '19 day D^', '20 - R', '21 -', '22 night N', '23 night N^', '24 night NR', '25 leave AL', '26 leave ADO', '27 - off', '28 - SND', '29 -', '30 -', '31 day D']);
  assert.deepEqual(await page.locator('.calendar th').allInnerTexts(), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  // The list has the same days, and only the ones that go in the calendar
  assert.deepEqual(await page.$$eval('.shifts li', list => list.map(li => li.dataset.date.slice(8))), ['18', '19', '22', '23', '24', '25', '26', '31']);
});

test('every picture and typeface the page asks for is there', async () => {
  const { page, choose } = await browser.open();
  const answers = [];
  page.on('response', r => answers.push(`${r.status()} ${new URL(r.url()).pathname}`));
  await page.reload();
  await choose({ cells: cellsFrom('D|D| | |N| | |AL| | | | | | '), mine: { hours: '48' } });
  await page.waitForLoadState('networkidle');
  assert.deepEqual(answers.filter(a => !a.startsWith('200')), []);
  for (const file of ['paws', 'cat-peeking', 'cat-awake', 'cat-asleep', 'cat-shades', 'mali-700', 'nunito-500']) assert.ok(answers.some(a => a.includes(file)), file);
});

test('the details can be changed after the roster is open', async () => {
  const { page, choose } = await browser.open();
  await choose();
  assert.equal(await page.locator('#name').count(), 0);
  await page.click('#change');
  await page.fill('#location', 'Ward 1');
  await page.click('text=Done');
  assert.match(await page.innerText('.chosen'), /WATTLE K\.\s+Ward 1, roster\.pdf/);
  await page.click('#change');
  await page.fill('#name', 'BANKSIA');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.problem');
  assert.equal(await page.locator('.calendar').count(), 0);
});

test('the name is remembered on the device', async () => {
  const { page, choose } = await browser.open();
  await choose();
  await page.reload();
  assert.equal(await page.inputValue('#name'), 'WATTLE K.');
});

test('shows the printed row, readable and not blank', async () => {
  const { page, choose } = await browser.open();
  await choose();
  const inks = await page.$$eval('.row-picture canvas', list => list.map(c => {
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const shades = new Set(); for (let i = 0; i < data.length; i += 4) shades.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    return shades.size;
  }));
  assert.equal(inks.length, 3);
  assert.ok(inks.every(n => n > 5), String(inks));
});
