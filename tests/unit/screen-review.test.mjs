import test from 'node:test';
import assert from 'node:assert/strict';
import { readScreenshot, reviewScreenshot } from '../../app/js/core/screen-review.js';
import { plan } from '../../app/js/core/events.js';
import { addDays } from '../../app/js/core/dates.js';

const [LIGHT, DARK, GREY, ORANGE] = [[95, 186, 71], [63, 131, 45], [123, 123, 123], [230, 160, 60]];
const box = (text, change = {}) => ({ text, sure: 92, again: text.split(' ').slice(1).join(''), paper: text.startsWith('N') ? DARK : text.startsWith('DO') ? GREY : LIGHT, covered: false, ...change });
const D = box('D 07:00 - 19:30');
const N = box('N 19:00 - 07:30');
const SEEN = ['D 07:00-19:30', 'N 19:00-07:30'];
// What services/screen.js gives back for a roster starting on this Monday, with these things on it
function read(days = {}, { first = '2027-01-18', weeks = 4, title = 'WARD 1 January 2027 — February 2027', picked, numbers } = {}) {
  const dates = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i));
  const digits = i => dates.slice(i * 7, i * 7 + 7).map(d => Number(d.slice(8))).join('');
  return { title, picked, numbers: numbers ?? Array.from({ length: weeks }, (_, i) => [digits(i), digits(i)]), cells: dates.map((_, i) => [days[i] ?? []].flat()) };
}
const check = (days, answers, seen = SEEN) => reviewScreenshot(readScreenshot(read(days)), answers, '2027-01-18', seen);
const kinds = result => result.days.map((d, i) => [i, d.kind]).filter(([, kind]) => kind !== 'none').map(p => p.join(' '));

test('the dates come from the month and the day numbers together', () => {
  assert.equal(readScreenshot(read()).dates[0], '2027-01-18');
  assert.equal(readScreenshot(read({}, { first: '2026-12-21', weeks: 2, title: 'December 2026 — January 2027 (Pay Cycle 2)' })).dates.at(-1), '2027-01-03');
  assert.equal(readScreenshot(read({}, { first: '2027-02-01', title: 'February 2027' })).dates.at(-1), '2027-02-28');
  // One misread digit in a week is fine
  assert.equal(readScreenshot(read({}, { weeks: 2, title: 'January 2027', numbers: [['1819202122232'], ['25262728298031']] })).dates[0], '2027-01-18');
});

test('dates that can’t be proved are refused', () => {
  const refuse = (options, words) => assert.throws(() => readScreenshot(read({}, options)), words);
  refuse({ title: 'WARD 1' }, /can’t read the month/);
  refuse({ title: 'January 2026 — February 2026' }, /don’t fit the month/);     // the wrong year puts them on other weekdays
  refuse({ title: 'March 2027 — April 2027' }, /don’t fit the month/);
  refuse({ first: '2027-01-17' }, /don’t fit the month/);                       // a week that starts on Sunday
  refuse({ numbers: [['18192021222324'], ['1234567'], ['891011121314'], ['15161718192021']] }, /don’t fit the month/);   // a week missing
  refuse({ numbers: [[], [], [], []] }, /don’t fit the month/);
});

test('the date at the top proves the month when a ward’s name is printed over it', () => {
  const over = { title: 'MADE UP HOSPITAL Ward 1AZFBebruary 2027', first: '2027-02-01' };
  for (const picked of ['01 Feb 2027', '03 Feb 2027', '28 Feb 2027']) {
    const { dates, unsure } = readScreenshot(read({}, { ...over, picked }));
    assert.deepEqual([dates[0], unsure], ['2027-02-01', ''], picked);
  }
  assert.equal(readScreenshot(read({}, { title: '', first: '2026-12-21', picked: '4 Jan 2027' })).dates[0], '2026-12-21');
  // Only the second of two months can be read
  const half = { title: 'MADE UP HOSPITAL Ward 1AMrzBch 2027 — April 2027', first: '2027-03-29' };
  for (const picked of ['31 Mar 2027', '']) assert.deepEqual([readScreenshot(read({}, { ...half, picked })).dates[0], readScreenshot(read({}, { ...half, picked })).unsure], ['2027-03-29', '']);
  assert.throws(() => readScreenshot(read({}, { ...half, title: 'Mrzch 2027 — June 2027', picked: '31 Mar 2027' })), /don’t fit the month/);   // a month that isn't there
  const refuse = (picked, words) => assert.throws(() => readScreenshot(read({}, { ...over, picked })), words);
  refuse('', /can’t read the month/);
  refuse('31 Feb 2027', /can’t read the month/);
  refuse('03 Fex 2027', /can’t read the month/);
  refuse('03 Jan 2027', /don’t fit the month/);
  refuse('03 Feb 2026', /don’t fit the month/);
});

test('if the month and the date at the top don’t agree, it’s asked about', () => {
  // March has the same day numbers as February in 2027, so they can't settle it
  const ids = (picked, title = 'February 2027') => reviewScreenshot(readScreenshot(read({ 0: D }, { title, first: '2027-02-01', picked })), {}, '2027-01-18', SEEN).questions;
  assert.deepEqual([ids(''), ids('03 Feb 2027')], [[], []]);
  assert.deepEqual(ids('03 Mar 2027').map(q => [q.id, q.title]), [['year-2027-02-01', 'This is for February 2027']]);
  assert.match(ids('03 Mar 2027')[0].text, /The date at the top isn’t one of these days/);
  // The same if the date is all there is, unless the end of the month's name can be seen
  assert.deepEqual(ids('03 Feb 2027', 'Ward 1AZFBebruary 2027'), []);
  assert.match(ids('03 Feb 2027', 'Ward 1AZ')[0].text, /The ward’s name covers the month/);
  assert.match(ids('03 Mar 2027', 'Ward 1AZFBebruary 2027')[0].title, /This is for March 2027/);   // a date that was misread
  const january = reviewScreenshot(readScreenshot(read({ 0: D }, { title: 'Ward 1AZ', picked: '20 Jan 2027' })), {}, '2027-01-18', SEEN);
  assert.deepEqual(january.questions, []);   // only October has these numbers too, and it's too far away
  // December has September's numbers, and its name ends the same way
  const autumn = title => readScreenshot(read({}, { title, first: '2027-09-06', weeks: 2, picked: '08 Sep 2027' })).unsure;
  assert.deepEqual([autumn('September 2027'), autumn('Ward 1Atember 2027')], ['', 'The ward’s name covers the month']);
});

test('no Monday in three years of rosters could be mistaken for another', () => {
  const title = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  for (let first = '2025-12-29'; first < '2028-12-31'; first = addDays(first, 7)) {
    for (const weeks of [2, 4, 5, 6]) {
      const [from, to] = [title(first), title(addDays(first, weeks * 7 - 1))];
      // With a ward's name over the first month, only the last can be read, and the other way round
      for (const words of [`${from} — ${to}`, `WARD 1xyz — ${to}`, `${from} — xyz`]) assert.equal(readScreenshot(read({}, { first, weeks, title: words })).dates[0], first, `${first} ${weeks} ${words}`);
    }
  }
});

test('shifts use the times printed on them', () => {
  const result = check({ 0: D, 1: N, 4: box('DO', { again: '' }), 9: box('D 10:00 - 14:00') }, {}, [...SEEN, 'D 10:00-14:00']);
  assert.deepEqual(result.questions, []);
  assert.equal(result.ready, true);
  assert.deepEqual(plan(result.days, 'Ward 1').map(e => [e.summary, e.start.dateTime, e.end.dateTime, e.location]), [
    ['Day shift', '2027-01-18T07:00:00', '2027-01-18T19:30:00', 'Ward 1'],
    ['Night shift', '2027-01-19T19:00:00', '2027-01-20T07:30:00', 'Ward 1'],
    ['Day shift', '2027-01-27T10:00:00', '2027-01-27T14:00:00', 'Ward 1'],
  ]);
  assert.deepEqual(result.leftOut, [{ code: 'DO', dates: ['2027-01-22'] }]);
});

test('times this person hasn’t confirmed before are asked about once each', () => {
  const first = check({ 0: D, 1: D, 5: N }, {}, []);
  assert.deepEqual(first.questions.map(q => q.id), ['times-D 07:00-19:30', 'times-N 19:00-07:30']);
  assert.match(first.questions[0].text, /Mon 18 Jan and Tue 19 Jan/);
  assert.equal(first.ready, false);
  assert.deepEqual(kinds(first), ['0 shift', '1 shift', '5 shift']);
  assert.equal(check({ 0: D, 5: N }, { 'times-D 07:00-19:30': 'same', 'times-N 19:00-07:30': 'same' }, []).ready, true);
  // A 19:30 misread as 12:30 is new, so it's caught
  const misread = check({ 0: D, 1: box('D 07:00 - 12:30') });
  assert.deepEqual(misread.questions.map(q => q.id), ['times-D 07:00-12:30']);
  const wrong = check({ 1: box('D 07:00 - 12:30') }, { 'times-D 07:00-12:30': 'none' });
  assert.deepEqual(kinds(wrong), []);
  assert.equal(wrong.days[1].missed, true);   // there is a shift, just not one that was read right
});

test('anything that isn’t read clearly is asked about', () => {
  for (const change of [{ sure: 50 }, { again: '07:00-18:30' }, { again: '' }, { covered: true }, { text: 'D 07:00 - 29:30' }, { text: 'D 0700 1930' }, { text: 'D 07:00 - 19:30 X' }, { text: '' }]) {
    const result = check({ 0: D, 3: box('D 07:00 - 19:30', change) });
    assert.deepEqual(result.questions.map(q => q.id), ['read-2027-01-21'], JSON.stringify(change));
    assert.equal(result.days[3].kind, 'unknown');
    assert.equal(result.ready, false);
    // Only what's elsewhere in the same colour is offered
    assert.deepEqual(result.questions[0].options.map(o => o.label), ['D, 7 am to 7:30 pm', 'Something else']);
  }
  const answered = check({ 0: D, 3: box('?', { covered: true }) }, { 'read-2027-01-21': 'D, 7 am to 7:30 pm' });
  assert.equal(answered.days[3].title, 'Day shift');
  assert.equal(answered.ready, true);
  const left = check({ 0: D, 3: box('?', { covered: true }) }, { 'read-2027-01-21': 'none' });
  assert.match(left.notes.join(), /Thu 21 Jan will have a question mark/);
  assert.equal(left.days[3].missed, true);   // so it's never shown as a day off
});

test('a colon that looks like something else doesn’t matter, but every digit does', () => {
  for (const text of ['D 07-00 - 19:30', 'D 07.00-19.30', 'D 0700 - 1930']) assert.equal(check({ 0: box(text, { again: '07:00-1930' }) }).ready, true, text);
  assert.equal(check({ 0: box('D 07.00 - 18.30', { again: '07:00-19:30' }) }).ready, false);
});

test('a picture that’s mostly unreadable is refused', () => {
  const blurry = box('D 07:00 - 19:30', { sure: 20 });
  assert.throws(() => check({ 0: blurry, 1: blurry, 2: D }), /can’t read most of the shifts/);
  assert.equal(check({ 0: blurry, 1: D, 2: D }).questions.length, 1);
});

test('an unknown code is asked about once, whatever it looks like', () => {
  const E = box('E 13:00 - 21:30', { paper: ORANGE });
  const result = check({ 0: E, 2: E, 4: box('AL', { again: '' }), 6: box('CONSTRUCTOR', { again: '' }) });
  assert.deepEqual(result.questions.map(q => q.title), ['“E, 1 pm to 9:30 pm” on Mon 18 Jan and Wed 20 Jan', '“AL” on Fri 22 Jan', '“CONSTRUCTOR” on Sun 24 Jan']);
  assert.deepEqual(result.questions[1].options.map(o => o.value), ['leave', 'none', 'later']);   // no times, so it can't be a shift
  const done = check({ 0: E, 2: E, 4: box('AL', { again: '' }) }, { 'code-E-13:00-21:30': 'shift', 'code-AL-': 'leave' });
  assert.deepEqual(done.days.filter(d => d.title).map(d => d.title), ['E shift', 'E shift', 'Leave']);
  assert.equal(done.ready, true);
});

test('A is an education day in the morning, and asked about at any other time', () => {
  const A = box('A 08:00 - 16:30');
  const result = check({ 3: A }, {}, [...SEEN, 'A 08:00-16:30']);
  assert.deepEqual([result.questions, result.ready], [[], true]);
  assert.deepEqual(plan(result.days, '').map(e => [e.summary, e.start.dateTime, e.end.dateTime]), [['Education day', '2027-01-21T08:00:00', '2027-01-21T16:30:00']]);
  assert.deepEqual(check({ 3: A }).questions.map(q => q.title.replace(/\s/g, ' ')), ['Education day, 8 am to 4:30 pm']);   // new times, like any shift's
  // On other wards it can be an afternoon shift
  const afternoon = check({ 3: box('A 13:00 - 21:30') });
  assert.match(afternoon.questions[0].text, /don’t know this abbreviation/);
  assert.equal(afternoon.ready, false);
  assert.match(check({ 3: box('A', { again: '' }) }).questions[0].text, /can’t see when it starts/);
});

test('leave is known, and has no shift on it', () => {
  const BROWN = [187, 183, 156];
  const annual = box('ANNUAL', { again: '', paper: BROWN });
  const sick = box('SICK 07:30 - 23:59', { paper: BROWN });
  const result = check({ 0: annual, 1: sick, 4: { ...annual, long: true }, 5: { ...annual, long: true } });
  assert.deepEqual([result.questions, result.ready], [[], true]);
  assert.deepEqual(result.days.filter(d => d.kind !== 'none').map(d => [d.date, d.kind, d.title, d.times]), [
    ['2027-01-18', 'allDay', 'Annual leave', undefined], ['2027-01-19', 'allDay', 'Sick leave', undefined], ['2027-01-22', 'allDay', 'Annual leave', undefined], ['2027-01-23', 'allDay', 'Annual leave', undefined],
  ]);
  // Part of a day, another colour, or times on a bar over several days: all of them are asked about
  assert.match(check({ 0: box('ANNUAL 07:00 - 11:00', { paper: BROWN }) }).questions[0].text, /doesn’t usually have times/);
  assert.match(check({ 0: box('ANNUAL', { again: '' }) }).questions[0].title, /ANNUAL isn’t light brown/);
  assert.deepEqual(check({ 0: { ...sick, long: true }, 1: { ...sick, long: true } }).questions.map(q => q.id), ['read-2027-01-18', 'read-2027-01-19']);
});

test('what an unknown code is only has to be said once', () => {
  const E = box('E 13:00 - 21:30', { paper: ORANGE });
  const seen = [...SEEN, 'code-E-13:00-21:30=shift'];
  const result = check({ 0: E }, {}, seen);
  assert.deepEqual([result.questions, result.days[0].title], [[], 'E shift']);
  assert.deepEqual([...result.remembered], [['code-E-13:00-21:30', 'E, 1 pm to 9:30 pm counts as a shift, because you said so before.']]);   // so it can be changed
  assert.equal(check({ 0: box('E 14:00 - 22:30', { paper: ORANGE }) }, {}, seen).questions.length, 1);   // other times are another shift
  assert.equal(check({ 0: E }).questions[0].remember, true);
});

test('any code can be left for later, which is never a day off', () => {
  const E = box('E 13:00 - 21:30', { paper: ORANGE });
  const left = check({ 0: E, 3: E }, { 'code-E-13:00-21:30': 'later' });
  assert.deepEqual([left.ready, left.days[0].missed, left.days[3].missed], [true, true, true]);
  assert.match(left.notes.join(), /Mon 18 Jan and Thu 21 Jan will have a question mark/);
});

test('a roster with an odd number of weeks is checked, in case one is hidden', () => {
  const ids = weeks => reviewScreenshot(readScreenshot(read({ 0: D }, { weeks, title: 'January 2027' })), {}, '2027-01-18', SEEN).questions.map(q => q.title);
  assert.deepEqual([ids(1), ids(2)], [['I can only see 1 week, up to Sun 24 Jan'], []]);
  assert.match(reviewScreenshot(readScreenshot(read({}, { weeks: 3 })), {}, '2027-01-18', SEEN).questions[0].title, /3 weeks, up to Sun 7 Feb/);
});

test('a roster for a long way from today is checked, in case the year was misread', () => {
  const ids = today => reviewScreenshot(readScreenshot(read({ 0: D })), {}, today, SEEN).questions.map(q => q.id);
  assert.deepEqual([ids('2027-01-01'), ids('2027-03-30')], [[], []]);
  assert.deepEqual([ids('2026-01-01'), ids('2027-06-01')], [['year-2027-01-18'], ['year-2027-01-18']]);
});

test('a shift in an unusual colour could be cancelled, so it’s asked about', () => {
  const result = check({ 0: D, 1: box('D 07:00 - 19:30', { paper: ORANGE }) });
  assert.match(result.questions[0].title, /isn’t green on Tue 19 Jan/);
  assert.deepEqual(kinds(result), ['0 shift', '1 unknown']);
  const id = result.questions[0].id;
  assert.deepEqual(kinds(check({ 0: D, 1: box('D 07:00 - 19:30', { paper: ORANGE }) }, { [id]: 'none' })), ['0 shift']);
});

test('two things on one day, and shifts that overlap, are asked about', () => {
  const two = check({ 0: [D, N] });
  assert.match(two.questions[0].title, /2 things on Mon 18 Jan/);
  assert.deepEqual(two.questions[0].options.map(o => o.value), ['D, 7 am to 7:30 pm', 'N, 7 pm to 7:30 am', 'none']);
  assert.match(check({ 0: N, 1: D }).questions[0].title, /Two shifts that overlap/);
  assert.equal(check({ 0: N, 1: N }).ready, true);
  assert.equal(check({ 0: N, 1: box('D 10:00 - 14:00') }, {}, [...SEEN, 'D 10:00-14:00']).ready, true);
});
