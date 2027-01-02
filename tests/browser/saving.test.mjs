import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './open-app.mjs';
import { fakeGoogle } from './fake-google.mjs';
import { cellsFrom } from '../make-roster.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
afterEach(() => browser.closePages());
after(() => browser.close());

test('a roster goes from PDF to calendar, and is read back', async () => {
  const { page, google, problems, choose, connect, save, day } = await browser.open();
  await page.fill('#location', 'Ward 1');
  await choose();
  assert.match(await day('2027-01-22'), /HDU Day 7 am to 7:30 pm Fri 22 Jan/);
  assert.match(await day('2027-01-28'), /HDU Night 7 pm to 7:30 am/);
  assert.equal(google.requests.length, 0);
  await connect();
  assert.equal(google.writes().length, 0, 'connecting must not change anything');
  await save();
  assert.match(await page.innerText('.result'), /Saved and checked/);
  assert.equal(await page.locator('.saved li').count(), 6);
  const saved = google.events();
  assert.deepEqual(saved.map(e => e.start.dateTime.slice(0, 16)), ['2027-01-22T07:00', '2027-01-23T07:00', '2027-01-24T07:00', '2027-01-28T19:00', '2027-01-29T19:00', '2027-01-30T19:00']);
  assert.equal(saved[3].end.dateTime, '2027-01-29T07:30:00+11:00');
  assert.equal(saved[0].location, 'Ward 1');
  assert.deepEqual(saved[0].reminders.overrides, [{ method: 'popup', minutes: 30 }]);
  assert.ok(google.writes().every(r => r.auth === 'Bearer fake-token'));
  assert.deepEqual(problems, []);
});

test('only her own shifts leave the device: no names, no roster, no other codes', async () => {
  const { contacted, choose, connect, save } = await browser.open();
  await choose();
  await connect();
  await save();
  const outside = contacted.filter(r => !r.url.startsWith(browser.url) && !r.url.startsWith('blob:'));
  assert.ok(outside.length > 5);
  for (const { url, body } of outside) {
    assert.match(url, /^https:\/\/(accounts\.google\.com\/gsi\/client|www\.googleapis\.com\/calendar\/v3\/)/);
    assert.doesNotMatch(url + body, /WATTLE|BANKSIA|IRONBARK|PDF/i);
  }
  assert.ok(contacted.filter(r => r.url.startsWith(browser.url)).every(r => !r.body));
});

test('the same roster again adds nothing, and uses the same calendar', async () => {
  const google = fakeGoogle();
  const first = await browser.open({ google });
  await first.choose(); await first.connect(); await first.save();
  const writes = google.writes().length;
  const second = await browser.open({ google });   // a new browser, so nothing is remembered on the device
  await second.choose(); await second.connect();
  assert.match(await second.page.innerText('.save'), /nothing to add/);
  assert.equal(google.writes().length, writes);
  assert.equal(google.calendars.length, 2);
});

test('two rosters in one visit go into the same calendar', async () => {
  const { page, google, problems, choose, connect, save } = await browser.open();
  await choose(); await connect(); await save();
  await page.click('text=Do another roster');
  await choose({ first: '2027-02-01' });
  assert.match(await page.innerText('.shifts'), /Fri 5 Feb/);
  await connect(); await save();
  await page.click('text=Do another roster');
  await choose({ first: '2027-02-01' });
  await choose({ first: '2027-02-15' });   // changing her mind about which file
  assert.match(await page.innerText('h2'), /15 to 28 February/);
  assert.equal(google.events().length, 12);
  assert.equal(google.calendars.length, 2);
  assert.deepEqual(problems, []);
});

test('a location typed last still goes on the shifts, and is found again from the calendar', async () => {
  const google = fakeGoogle();
  const { page, choose, connect, save } = await browser.open({ google });
  await choose();
  await page.click('#change');
  await page.fill('#location', 'Ward 1');
  await connect(); await save();
  assert.ok(google.events().every(e => e.location === 'Ward 1'));
  const other = await browser.open({ google });
  await other.choose({ first: '2027-02-01' });
  await other.connect(); await other.save();
  assert.equal(google.events().filter(e => e.location === 'Ward 1').length, 12);
});

test('swaps made in the calendar are asked about and kept', async () => {
  const google = fakeGoogle();
  const first = await browser.open({ google });
  await first.choose(); await first.connect(); await first.save();
  const [moved, deleted] = google.events();
  google.put({ ...moved, start: { dateTime: '2027-01-26T07:00:00+11:00' }, end: { dateTime: '2027-01-26T19:30:00+11:00' } });
  google.put({ id: deleted.id, status: 'cancelled' });
  const writes = google.writes().length;

  const { page, choose, connect, pick, goOff } = await browser.open({ google });
  await choose(); await connect();
  assert.equal(await page.locator('.question').count(), 2);
  assert.equal(await goOff(), true);
  await pick('changed-', 'Keep my calendar');
  await pick('deleted-', 'Leave it out');
  assert.match(await page.innerText('.save'), /nothing to add/);
  assert.equal(google.writes().length, writes);
});

test('a reissued roster changes only what she agrees to', async () => {
  const google = fakeGoogle();
  const first = await browser.open({ google });
  await first.choose(); await first.connect(); await first.save();
  const { page, choose, connect, save, pick } = await browser.open({ google });
  // 22 Jan becomes a night, 23 Jan goes, 27 Jan is new
  await choose({ cells: cellsFrom('off|off| | |N^| |D^| | |D|N^|N^|N^| ') });
  await connect();
  await pick('changed-', 'Use the roster');
  await pick('extra-', 'Remove it');
  assert.match(await page.innerText('.save'), /1 to add, 1 to change, 1 to remove/);
  await save();
  assert.match(await page.innerText('.result'), /Saved and checked[\s\S]*it matches the roster/);
  const live = google.events().filter(e => e.status !== 'cancelled').map(e => `${e.start.dateTime.slice(5, 13)} ${e.summary}`).sort();
  assert.deepEqual(live, ['01-22T19 HDU Night', '01-24T07 HDU Day', '01-27T07 ICU Day', '01-28T19 HDU Night', '01-29T19 HDU Night', '01-30T19 HDU Night']);
});

test('it doesn’t say the calendar matches the roster when she kept something different', async () => {
  const google = fakeGoogle();
  const first = await browser.open({ google });
  await first.choose(); await first.connect(); await first.save();
  const { page, choose, connect, save, pick } = await browser.open({ google });
  await choose({ cells: cellsFrom('off|off| | |N^| |D^| | |D|N^|N^|N^| ') });
  await connect();
  await pick('changed-', 'Keep my calendar');
  await pick('extra-', 'Keep it');
  await save();
  const words = await page.innerText('.result');
  assert.match(words, /this is all there\. I left 2 other days the way you said/);
  assert.doesNotMatch(words, /matches the roster/);
});

// The shifts went in, but the answer to "what's there now?" never came back
const savedButNotReadBack = async open => {
  let saved = false;
  open.google.failWhen = r => { if (r.method === 'POST' && r.path.endsWith('/events')) saved = true; return saved && r.method === 'GET' && 403; };
  await open.save();
  open.google.failWhen = null;
};

test('after a save is cut off, the calendar is looked at again before anything else', async () => {
  const open = await browser.open();
  const { page, google, choose, connect, save, pick } = open;
  await choose({ cells: cellsFrom('D|X| | |D|D| | | | |N|N|N| '), mine: { hours: '84' } });
  await pick('code-', 'ICU Day');
  await connect();
  await savedButNotReadBack(open);
  assert.match(await page.innerText('.save'), /may already be in your calendar/);
  await pick('code-', 'Leave it out');   // a change of mind, with the shift already in there
  await page.click('#go:has-text("Look at my calendar again")');
  await page.waitForSelector('[data-question^="extra-"]');
  await pick('extra-', 'Remove it');
  assert.match(await page.innerText('.save'), /1 to remove/);
  await save();
  assert.match(await page.innerText('.result'), /it matches the roster/);
  assert.equal(google.events().find(e => e.id === 'rl20270119').status, 'cancelled');
  assert.equal(google.calendars.length, 2);
});

test('two tabs open the first time still make one calendar, with each shift once', async () => {
  const google = fakeGoogle();
  const [first, second] = [await browser.open({ google }), await browser.open({ google })];
  for (const tab of [first, second]) { await tab.choose(); await tab.connect(); }
  await first.save();
  await second.page.click('#go');
  await second.page.waitForSelector('.save:has-text("nothing to add")');
  assert.equal(google.calendars.length, 2);   // her own, and this one
  assert.equal(google.events().length, 6);
});

test('a calendar made by another tab for a different fortnight is used without asking', async () => {
  const google = fakeGoogle();
  const [first, second] = [await browser.open({ google }), await browser.open({ google })];
  await first.choose(); await first.connect();
  await second.choose({ first: '2027-02-01' }); await second.connect();
  await first.save(); await second.save();
  assert.match(await second.page.innerText('.result'), /Saved and checked/);
  assert.equal(google.calendars.length, 2);
  assert.equal(google.events().length, 12);
});

test('a calendar that’s deleted while the page is open gets made again', async () => {
  const google = fakeGoogle();
  const first = await browser.open({ google });
  await first.choose(); await first.connect(); await first.save();
  const { page, choose, connect, save } = await browser.open({ google });
  await choose({ first: '2027-02-01' }); await connect();
  google.remove('work');
  await save();
  assert.match(await page.innerText('.problem'), /404/);
  await page.click('#go:has-text("Look at my calendar again")');
  await page.waitForSelector('.save:has-text("a new calendar")');
  await save();
  assert.match(await page.innerText('.result'), /Saved and checked/);
  assert.equal(google.events().length, 6);
});

test('the name can’t change while the calendar is being looked at', async () => {
  const { page, google, choose } = await browser.open();
  await choose();
  await page.click('#change');
  let answer;
  google.wait = new Promise(resolve => { answer = resolve; });
  await page.click('#go');
  await page.waitForSelector('#app[data-busy="Looking at your calendar"]');
  assert.equal(await page.isDisabled('#name'), true);
  answer();
  await page.waitForSelector('#go:has-text("Save to calendar")');
  assert.equal(await page.isDisabled('#name'), false);
});

test('a shift Google won’t take is reported, never counted as saved', async () => {
  const google = fakeGoogle();
  google.failWhen = r => r.method === 'POST' && r.body?.id === 'rl20270128' && 400;
  const { page, choose, connect, save } = await browser.open({ google });
  await choose(); await connect(); await save();
  assert.match(await page.innerText('.problem'), /1 thing didn’t save[\s\S]*HDU Night, Thu 28 Jan/);
  assert.doesNotMatch(await page.innerText('.result'), /Saved and checked/);
  google.failWhen = null;
  await page.click('text=Try those again');
  await page.waitForSelector('#go:has-text("Save to calendar")');
  assert.match(await page.innerText('.save'), /1 to add/);
  await save();
  assert.match(await page.innerText('.result'), /Saved and checked/);
  assert.equal(google.events().length, 6);
});

test('a dropped connection part way through is retried without doubling up', async () => {
  const google = fakeGoogle();
  let failures = 0;
  google.failWhen = r => r.method === 'POST' && r.path.endsWith('/events') && failures++ < 2 && 503;
  const { page, choose, connect, save } = await browser.open({ google });
  await choose(); await connect(); await save();
  assert.match(await page.innerText('.result'), /Saved and checked/);
  assert.equal(google.events().length, 6);
});

// Rare, but it would put every shift in her calendar twice
test('there’s only ever one calendar, even if Google makes it and the answer gets lost', async () => {
  const google = fakeGoogle();
  google.loseAnswer = r => r.method === 'POST' && r.path === '/calendars';
  const { page, choose, connect, save } = await browser.open({ google });
  await choose(); await connect(); await save();
  assert.match(await page.innerText('.result'), /Saved and checked/);
  assert.equal(google.calendars.length, 2);   // her own, and this one
  assert.equal(google.events().length, 6);
});

test('if it can’t tell whether the calendar was made, it stops, and looks again before trying', async () => {
  const google = fakeGoogle();
  google.failWhen = r => r.method === 'POST' && r.path === '/calendars' && 503;
  const { page, choose, connect, save } = await browser.open({ google });
  await choose(); await connect(); await save();
  assert.match(await page.innerText('.problem'), /nothing has been saved/);
  assert.equal(google.requests.filter(r => r.method === 'POST').length, 1);
  assert.match(await page.innerText('#go'), /Connect Google Calendar/);
});

test('answers can’t change while the calendar is being looked at or saved to', async () => {
  const google = fakeGoogle();
  const first = await browser.open({ google });
  await first.choose(); await first.connect(); await first.save();
  const { page, choose, pick } = await browser.open({ google });
  await choose({ mine: { hours: '60' } });
  await pick('hours', 'checked it');
  let answer;
  google.wait = new Promise(resolve => { answer = resolve; });
  await page.click('#go');
  await page.waitForSelector('#app[data-busy="Looking at your calendar"]');
  assert.equal(await page.locator('.question input:enabled').count(), 0);
  answer();
  await page.waitForSelector('.save:has-text("nothing to add")');
  // Changing one afterwards still uses the calendar that was found
  await page.locator('[data-question^=hours] input').uncheck();
  await pick('hours', 'checked it');
  assert.match(await page.innerText('.save'), /nothing to add/);
  assert.equal(google.calendars.length, 2);
});

test('two calendars from this app are told apart by what’s on them', async () => {
  const google = fakeGoogle();
  const first = await browser.open({ google });
  await first.choose(); await first.connect(); await first.save();
  google.calendars.push({ ...google.calendars[1], id: 'other' });
  const { page, choose, connect } = await browser.open({ google });
  google.addList('other');
  await choose(); await connect();
  assert.match(await page.innerText('.problem'), /“Work shifts” with 6 shifts and “Work shifts” with no shifts/);
});

test('being signed out part way says so and offers to connect again', async () => {
  const google = fakeGoogle();
  google.failWhen = r => r.method === 'POST' && r.body?.id === 'rl20270124' && 401;
  const { page, choose, connect, save } = await browser.open({ google });
  await choose(); await connect(); await save();
  assert.match(await page.innerText('.problem'), /signed you out/);
  google.failWhen = null;
  await page.click('#go:has-text("Connect Google Calendar")');
  await page.waitForSelector('#go:has-text("Save to calendar")');
  assert.match(await page.innerText('.save'), /4 to add/);
});
