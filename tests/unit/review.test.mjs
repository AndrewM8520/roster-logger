import test from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../../app/js/core/codes.js';
import { readRoster, findRow } from '../../app/js/core/roster.js';
import { review, wrongTotals } from '../../app/js/core/review.js';
import { ME, cellsFrom, rosterPages, sampleStaff } from '../make-roster.mjs';

const TODAY = '2026-12-26';
function check(cells, { mine, change, answers, newPerson } = {}) {
  const staff = sampleStaff(cells && cellsFrom(cells), mine);
  const roster = readRoster(rosterPages({ staff, change }), TODAY);
  return review(roster, findRow(roster, ME).row, answers, TODAY, newPerson);
}
const titles = result => result.days.filter(d => d.title).map(d => `${d.date.slice(5)} ${d.title}`);
const ids = result => result.questions.map(q => q.id);

test('^ is HDU, no ^ is ICU, and a requested shift is a normal shift', () => {
  const says = code => { const c = readCode(code); return c && `${c.title}${c.requested ? ' requested' : ''}`; };
  assert.equal(says('D'), 'ICU Day');
  assert.equal(says('N'), 'ICU Night');
  assert.equal(says('D^'), 'HDU Day');
  assert.equal(says('N^'), 'HDU Night');
  assert.equal(says('DR'), 'ICU Day requested');
  assert.equal(says('NR^'), 'HDU Night requested');
  assert.equal(says('AL'), 'Annual leave');
  assert.equal(says('ADO'), 'ADO');
});

test('someone new can’t save until they say the shift times are theirs', () => {
  const ward = answer => { const { questions, ready, otherWard } = check(undefined, { newPerson: true, answers: { ward: answer } }); return [questions.length, ready, otherWard]; };
  assert.deepEqual(ward(''), [1, false, false]);
  assert.deepEqual(ward('no'), [1, false, true]);
  assert.deepEqual(ward('yes'), [1, true, false]);
  assert.equal(check().ready, true);
});

test('anything else is unknown, even when it’s close', () => {
  for (const code of ['D?', 'N10', 'N10^', 'D-FL', 'SNDR', 'PH', '7', '1315', 'AL^', 'D^^', '^', 'DN', 'TOSTRING', 'CONSTRUCTOR']) assert.equal(readCode(code), null, code);
  for (const code of ['R', 'off', 'OFF', 'SND', 'SNN', 'PAT', '4EHSTUDY', '4eh STUDY']) assert.equal(readCode(code).kind, 'none', code);
});

test('a clean fortnight needs no answers', () => {
  const result = check();
  assert.equal(result.ready, true);
  assert.deepEqual(result.questions, []);
  assert.deepEqual(titles(result), ['01-22 HDU Day', '01-23 HDU Day', '01-24 HDU Day', '01-28 HDU Night', '01-29 HDU Night', '01-30 HDU Night']);
  assert.deepEqual(result.leftOut, [{ code: 'off', dates: ['2027-01-18', '2027-01-19'] }]);
});

test('an unknown code blocks saving until it’s answered, and is never guessed', () => {
  const cells = 'D|D?| | |D|D| | | | |N|N|N| ';
  const before = check(cells, { mine: { hours: '84' } });
  assert.equal(before.ready, false);
  assert.deepEqual(ids(before), ['code-2027-01-19']);
  assert.match(before.questions[0].text, /72|84 hours counts it as 12/);
  assert.equal(before.days[1].kind, 'unknown');
  const after = check(cells, { mine: { hours: '84' }, answers: { 'code-2027-01-19': 'hdu-day' } });
  assert.equal(after.ready, true);
  assert.equal(after.days[1].title, 'HDU Day');
  const nonsense = check(cells, { mine: { hours: '84' }, answers: { 'code-2027-01-19': 'whatever' } });
  assert.equal(nonsense.ready, false);
});

test('hours that don’t add up have to be checked', () => {
  const result = check('D|D|D| | | | |N|N|N| | | | ', { mine: { hours: '84' } });
  assert.deepEqual(ids(result), ['hours-72-84']);
  assert.match(result.questions[0].title, /72, but the roster says 84/);
  assert.equal(check('D|D|D| | | | |N|N|N| | | | ', { mine: { hours: '84' }, answers: { 'hours-72-84': 'checked' } }).ready, true);
  // Ticking off one difference doesn't tick off another
  assert.equal(check('D|D|D| | | | |N|N|N| | | | ', { mine: { hours: '96' }, answers: { 'hours-72-84': 'checked' } }).ready, false);
  assert.deepEqual(ids(check('D|D|D| | | | |N|N|N| | | | ', { mine: { hours: null } })), ['hours']);
});

test('the hours are still checked once an unknown code has been answered', () => {
  const cells = 'D|X|D| | | | |N|N|N| | | | ';
  const answered = (hours, choice) => ids(check(cells, { mine: { hours }, answers: { 'code-2027-01-19': choice } }));
  assert.deepEqual(answered('72', 'icu-day'), ['code-2027-01-19']);
  assert.deepEqual(answered('60', 'icu-day'), ['code-2027-01-19', 'hours-72-60']);
  assert.deepEqual(answered('60', 'none'), ['code-2027-01-19']);
  assert.deepEqual(answered('68', 'none'), ['code-2027-01-19']);
  assert.deepEqual(answered('84', 'none'), ['code-2027-01-19', 'hours-60-84']);
});

test('an ADO can count as 8 or 12 hours, and nothing else', () => {
  const cells = 'D|D|ADO| | | | |N|N| | | | | ';
  assert.equal(check(cells, { mine: { hours: '56' } }).ready, true);
  assert.equal(check(cells, { mine: { hours: '60' } }).ready, true);
  assert.equal(check(cells, { mine: { hours: '48' } }).ready, false);
});

test('a day shift straight after a night has to be checked, including one that was just chosen', () => {
  assert.equal(check('N|D| | | | | | | | | | | | ').questions[0].title, 'A day shift straight after a night shift');
  assert.equal(check('D|N| | | | | | | | | | | | ').ready, true);
  const answers = { 'code-2027-01-19': 'icu-day' };
  const chosen = check('N|X| | | | | | | | | | | | ', { mine: { hours: '24' }, answers });
  assert.equal(chosen.questions.length, 2);
  assert.equal(chosen.ready, false);
});

test('staff numbers that don’t match the roster’s own have to be checked', () => {
  const result = check(undefined, { change: { totals: t => { t.night[3] += 1; } } });
  assert.deepEqual(ids(result), ['totals']);
  assert.match(result.questions[0].title, /21 Jan/);
  const none = check(undefined, { change: { noTotals: true } });
  assert.equal(none.ready, true);
  assert.match(none.notes[0], /no staff numbers/);
});

test('one column read as the next date shows up in the staff numbers', () => {
  const roster = readRoster(rosterPages(), TODAY);
  assert.deepEqual(wrongTotals(roster), []);
  const slipped = { ...roster, rows: roster.rows.map(r => ({ ...r, cells: [r.cells.at(-1), ...r.cells.slice(0, -1)] })) };
  assert.ok(wrongTotals(slipped).length > 5);
});

test('a page with no dates, and extra text by the row, have to be checked', () => {
  const pages = [...rosterPages(), { number: 4, items: [{ text: 'Notes', x: 50, y: 700, width: 20 }] }];
  const roster = readRoster(pages, TODAY);
  assert.deepEqual(ids(review(roster, findRow(roster, ME).row, {}, TODAY)), ['pages']);
  assert.deepEqual(ids(check(undefined, { mine: { extra: [['AL', 560]] } })), ['strays']);
  assert.deepEqual(ids(check(undefined, { mine: { nudge: { 4: 9 } } })), ['place-2027-01-22']);
});

test('a code before the first date has to be checked, and anything else there is only mentioned', () => {
  const code = check(undefined, { mine: { beside: 'N' } });
  assert.deepEqual([ids(code), code.ready, code.notes], [['beside'], false, []]);
  const words = check(undefined, { mine: { beside: 'AGENCY' } });
  assert.deepEqual([ids(words), words.ready, words.notes], [[], true, ['“AGENCY” is written beside your name.']]);
});
