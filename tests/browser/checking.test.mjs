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
  await page.locator('[data-question^=hours] input').uncheck();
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

test('a slip in the name still gets a suggestion, and one with nothing on its row can’t be ticked off', async () => {
  const { page, choose } = await browser.open();
  await choose({ name: 'Kim Watle' });
  assert.match(await page.innerText('.problem'), /Did you mean WATTLE K\./);
  await choose({ name: 'WATTLE K', cells: cellsFrom(' | | | | | | | | | | | | | '), mine: { hours: null } });
  assert.match(await page.innerText('.problem'), /nothing I can read next to WATTLE K/);
  assert.equal(await page.locator('.calendar').count(), 0);
});

test('the name can’t change while a roster is being read, so half of one is never looked for', async () => {
  const { page, choose } = await browser.open();
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function slow() { await new Promise(resolve => { globalThis.carryOn = resolve; }); return read.call(this); };
  });
  await page.fill('#name', 'WATTLE');
  const chosen = choose({ name: null });
  await page.waitForFunction(() => globalThis.carryOn);
  assert.equal(await page.isDisabled('#name'), true);
  await page.evaluate(() => globalThis.carryOn());
  await chosen;
  assert.match(await page.innerText('.problem'), /“WATTLE” isn’t on this roster/);
});

test('choosing the roster first and typing the name after works too', async () => {
  const { page, choose } = await browser.open();
  await choose({ name: null });
  assert.match(await page.innerText('.problem'), /Type your name/);
  await page.fill('#name', 'WATTLE K');
  await page.click('text=Find my shifts');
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

test('a personal link fills in the details, and they’re never sent anywhere', async () => {
  const { page, choose, contacted } = await browser.open({ link: '#name=WATTLE%20K.&work=Ward%201' });
  assert.equal(await page.inputValue('#name'), 'WATTLE K.');
  assert.equal(await page.inputValue('#location'), 'Ward 1');
  await choose({ name: null });
  assert.match(await page.innerText('.chosen'), /WATTLE K\.\s+Ward 1/);
  // Changed by hand, so the same link doesn't change it back
  await page.click('#change');
  await page.fill('#location', 'Ward 2');
  await page.click('text=Done');
  await page.reload();
  assert.equal(await page.inputValue('#location'), 'Ward 2');
  assert.ok(contacted.every(r => !/WATTLE|Ward/i.test(r.url.split('#')[0] + r.body)));
  // Another link opened in the same tab
  await page.evaluate(() => { location.hash = 'name=BANKSIA%20J.&work=Ward%203'; });
  await page.waitForFunction(() => document.getElementById('name')?.value === 'BANKSIA J.');
  assert.equal(await page.inputValue('#location'), 'Ward 3');
  // Anyone can write a link, so one can't put a web address on every shift. What was saved is still there.
  for (const work of ['https://example.com/pay', 'example.com', 'a.co/pay']) {
    await page.goto('about:blank');
    await page.goto(`${browser.url}#name=BANKSIA%20J.&work=${work}`);
    await page.waitForSelector('#location');
    assert.equal(await page.inputValue('#location'), 'Ward 2', work);
  }
});

test('someone new says whether the shift times are theirs, and can’t save if they aren’t', async () => {
  const { page, choose, pick, goOff } = await browser.open({ ward: '' });
  await choose();
  assert.match(await page.innerText('.question'), /Are these your shift times\?\s+D is 7\sam to 7:30\spm, N is 7\spm to 7:30\sam/);
  assert.equal(await goOff(), true);
  await pick('ward', 'mine are different');
  assert.equal(await goOff(), true);
  assert.match(await page.innerText('.save'), /can’t save yours/);
  await page.reload();
  await choose();
  assert.equal(await goOff(), true, 'a no is remembered');
  await pick('ward', 'they’re right');
  assert.equal(await goOff(), false);
  await page.reload();
  await choose();
  assert.equal(await page.locator('.question').count(), 0);
});

// A worker doesn't get the page's policy, and this one has everyone's shifts in it
test('the part that reads the PDF can’t contact anywhere else', async () => {
  const reply = await fetch(`${browser.url}vendor/pdf.worker.min.mjs`);
  assert.match(reply.headers.get('content-security-policy'), /default-src 'none'.*connect-src 'self'/);
  const { page, choose, problems } = await browser.open();
  await choose();
  assert.equal(await page.locator('.calendar').count(), 1);
  assert.deepEqual(problems, []);
});

test('the page says what it does and links to its privacy page, even to a checker that runs no scripts', async () => {
  const [home, privacy] = await Promise.all(['', 'privacy.html'].map(path => fetch(browser.url + path).then(r => r.text())));
  const text = html => html.replace(/<!--[\s\S]*?-->|<[^>]+>/g, '').replace(/\s+/g, ' ');
  for (const html of [home, privacy]) assert.equal(text(html.match(/<h1>.*<\/h1>/)[0]), 'Roster Logger');
  assert.match(text(home), /Roster Logger is for people whose ward roster comes as a PDF\..*puts them in your own Google Calendar/);

  const { page, problems } = await browser.open();
  await page.goto(new URL(await page.getAttribute('footer a', 'href'), browser.url).href);
  assert.match(await page.innerText('main'), /Your roster stays on your device/);
  assert.equal(await page.locator('#terms').count(), 1);
  assert.deepEqual(problems, []);
});

test('what’s left to check is counted at the top, and one tap goes to it', async () => {
  const { page, choose, pick } = await browser.open();
  await choose({ cells: cellsFrom('D|D?| | |D|D| | | | |N|N|N| '), mine: { hours: '99' } });
  assert.match(await page.innerText('.jump'), /6 shifts\s+1 to check/);
  assert.equal(await page.locator('.question').first().evaluate(q => q.getBoundingClientRect().top > innerHeight), true);
  await page.click('.jump button');
  await page.waitForFunction(() => { const { top } = document.querySelector('.question').getBoundingClientRect(); return top >= 0 && top < 40; });
  assert.equal(await page.evaluate(() => document.activeElement.type), 'radio');
  await pick('code-', 'ICU Day');   // which leaves the total as the next question
  assert.match(await page.innerText('.jump'), /7 shifts\s+1 to check/);
  await pick('hours', 'checked it');
  assert.equal(await page.locator('.jump button').count(), 0);
});

test('changing the details doesn’t bring up a phone’s keyboard', async () => {
  const { page, choose } = await browser.open();
  await choose();
  await page.click('#change');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'details');
});

// Netlify adds this to the live page only. When its styles were blocked, it opened out over the
// buttons on any screen that wasn't exactly 390 by 844.
test('Netlify’s badge can use its own styles on any size of screen', async () => {
  const { page, problems } = await browser.open();
  const colour = await page.evaluate(() => new Promise(resolve => {
    const badge = document.createElement('iframe');
    badge.srcdoc = `<style>:root { --width: ${innerWidth}px } p { color: rgb(1, 2, 3) }</style><p>Badge</p>`;
    badge.onload = () => resolve(getComputedStyle(badge.contentDocument.querySelector('p')).color);
    document.body.append(badge);
  }));
  assert.equal(colour, 'rgb(1, 2, 3)');
  assert.deepEqual(problems, []);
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
  // Each printed column is under the same day in the calendar
  const edges = await page.evaluate(() => ['.calendar tbody tr', '.row-picture canvas:last-child'].map(s => { const { left, right } = document.querySelector(s).getBoundingClientRect(); return [left, right]; }));
  assert.ok(edges[0].every((x, i) => Math.abs(x - edges[1][i]) < 2), String(edges));
  assert.ok(inks.every(n => n > 5), String(inks));
});
