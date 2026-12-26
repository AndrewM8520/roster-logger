import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startBrowser } from './open-app.mjs';
import { fakeGoogle } from './fake-google.mjs';
import { cellsFrom } from '../make-roster.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
afterEach(() => browser.closePages());
after(() => browser.close());

test('an unknown abbreviation is flagged and stops saving until it’s answered', async () => {
  const { page, google, choose, pick, goOff, day } = await browser.open();
  await choose({ cells: cellsFrom('D|D?| | |D|D| | | | |N|N|N| '), mine: { hours: '84' } });
  assert.match(await page.innerText('.questions'), /1 thing[\s\S]*“D\?” on Tue 19 Jan[\s\S]*don’t know this abbreviation/);
  assert.match(await day('2027-01-19'), /Not sure/);
  assert.equal(await goOff(), true);
  await pick('code-2027-01-19', 'ICU Day');
  assert.match(await day('2027-01-19'), /ICU Day 7 am to 7:30 pm/);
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
  assert.equal(await page.locator('.fortnight').count(), 0);
  assert.match(await page.innerText('.problem'), /isn’t on this roster/);
  await page.click('.problem button');
  await page.waitForSelector('.fortnight');
  assert.equal(await page.inputValue('#name'), 'WATTLE K.');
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

test('no accessibility problems in light or dark, on a phone or a laptop', async () => {
  const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  for (const options of [{ colorScheme: 'light' }, { colorScheme: 'dark' }, { viewport: { width: 1280, height: 800 } }]) {
    const { page, choose, pick, connect } = await browser.open({ bypassCSP: true, ...options });
    const scan = async where => {
      const { violations } = await page.evaluate(() => globalThis.axe.run());
      assert.deepEqual(violations.map(v => `${v.id}: ${v.nodes[0].html}`), [], `${where} ${JSON.stringify(options)}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${where} scrolls sideways`);
    };
    await page.evaluate(axe);
    await scan('start');
    await choose({ cells: cellsFrom('D|D?|AL|ADO| | |R| | |N|N| | | '), mine: { hours: '99' } });
    await scan('questions');
    await pick('code-', 'ICU Day'); await pick('hours', 'checked it');
    await connect();
    await scan('ready to save');
  }
});
