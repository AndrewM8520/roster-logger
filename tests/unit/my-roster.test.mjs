import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, cleanData, compareDays, dayWords, entryByHand, entryFor, nextShift, savedUpTo, usualTimes, weeksOf } from '../../app/js/core/my-roster.js';

const DAY = { kind: 'shift', code: 'D', shift: 'day', title: 'Day shift', times: { start: '07:00', end: '19:30' } };
const NIGHT = { kind: 'shift', code: 'N', shift: 'night', title: 'Night shift', times: { start: '19:00', end: '07:30' } };
const OFF = { kind: 'none', code: '' };
const read = days => Object.entries(days).map(([date, day]) => ({ date, ...day }));

test('a new roster is added, and one that’s been reissued says what changed', () => {
  const first = compareDays(read({ '2027-01-18': DAY, '2027-01-19': OFF }), {});
  assert.deepEqual([...first.states.values()], ['new', 'new']);
  assert.deepEqual(first.changes, { '2027-01-18': DAY, '2027-01-19': OFF });   // days off are kept, so they aren't "no roster yet"
  const again = compareDays(read({ '2027-01-18': NIGHT, '2027-01-19': OFF }), first.changes);
  assert.deepEqual([...again.states.values()], ['update', 'same']);
  assert.deepEqual(again.before.get('2027-01-18'), DAY);
  assert.equal(again.ready, true);
});

test('a day that was changed by hand is asked about, and kept unless they say otherwise', () => {
  const saved = { '2027-01-18': entryByHand({ kind: 'none' }), '2027-01-19': DAY };
  const days = read({ '2027-01-18': DAY, '2027-01-19': DAY });
  const asked = compareDays(days, saved);
  assert.deepEqual(asked.questions.map(q => [q.title, q.text]), [['You changed Mon 18 Jan to: No shift', 'The screenshot has: Day shift, 7 am to 7:30 pm.']]);
  assert.equal(asked.ready, false);
  assert.equal(asked.changes['2027-01-18'], undefined);
  const kept = compareDays(days, saved, { 'mine-2027-01-18': 'keep' });
  assert.equal(kept.ready, true);
  assert.equal(kept.changes['2027-01-18'], undefined);
  assert.deepEqual(compareDays(days, saved, { 'mine-2027-01-18': 'roster' }).changes['2027-01-18'], DAY);
  // Once the roster says the same thing, it isn't a change any more
  assert.deepEqual(compareDays(read({ '2027-01-19': DAY }), { '2027-01-19': { ...DAY, code: '', byHand: true } }).changes['2027-01-19'], DAY);
});

test('a day that couldn’t be read is a question mark, even over one that could be last time', () => {
  const missed = { kind: 'none', code: '', missed: true };
  assert.deepEqual(compareDays(read({ '2027-01-18': missed }), {}).changes, { '2027-01-18': { kind: 'unknown', code: '' } });
  // It could have changed, so the old shift can't stay there looking certain
  const again = compareDays(read({ '2027-01-18': missed }), { '2027-01-18': DAY });
  assert.deepEqual([again.changes, again.states.get('2027-01-18'), again.before.get('2027-01-18')], [{ '2027-01-18': { kind: 'unknown', code: '' } }, 'update', DAY]);
  // One they set themselves is asked about
  const byHand = { '2027-01-18': { ...DAY, byHand: true } };
  const asked = compareDays(read({ '2027-01-18': missed }), byHand);
  assert.deepEqual([asked.ready, asked.changes, asked.questions[0].options.map(o => o.label)], [false, {}, ['Keep my change', 'Show a question mark']]);
  assert.deepEqual(compareDays(read({ '2027-01-18': missed }), byHand, { 'mine-2027-01-18': 'keep' }).changes, {});
  assert.equal(compareDays(read({ '2027-01-18': missed }), byHand, { 'mine-2027-01-18': 'roster' }).changes['2027-01-18'].kind, 'unknown');
});

test('shifts that overlap where two rosters meet are asked about', () => {
  const before = compareDays(read({ '2027-01-18': DAY }), { '2027-01-17': NIGHT });
  assert.equal(before.questions[0].title, 'Two shifts that overlap');
  assert.equal(before.ready, false);
  const after = compareDays(read({ '2027-01-17': NIGHT }), { '2027-01-18': DAY });
  assert.equal(after.questions.length, 1);
  assert.equal(compareDays(read({ '2027-01-17': NIGHT, '2027-01-18': DAY }), {}).questions.length, 0);   // the reading asks about these
  assert.equal(compareDays(read({ '2027-01-18': NIGHT }), { '2027-01-17': NIGHT }).questions.length, 0);
});

test('the next shift is the one that hasn’t finished', () => {
  const days = { '2027-01-18': DAY, '2027-01-19': NIGHT, '2027-01-20': OFF, '2027-01-21': DAY };
  const at = (date, time) => { const next = nextShift(days, { date, time }); return next && [next.date, next.on, next.missing]; };
  assert.deepEqual(at('2027-01-18', '06:59'), ['2027-01-18', false, null]);
  assert.deepEqual(at('2027-01-18', '07:00'), ['2027-01-18', true, null]);
  assert.deepEqual(at('2027-01-18', '19:30'), ['2027-01-19', false, null]);
  assert.deepEqual(at('2027-01-20', '03:00'), ['2027-01-19', true, null]);     // still on, after midnight
  assert.deepEqual(at('2027-01-20', '07:30'), ['2027-01-21', false, null]);
  assert.equal(at('2027-01-21', '20:00'), null);
  assert.equal(nextShift({}, { date: '2027-01-18', time: '09:00' }), null);
});

test('it says when an earlier shift could be missing', () => {
  assert.equal(nextShift({ '2027-01-18': OFF, '2027-01-21': DAY }, { date: '2027-01-18', time: '09:00' }).missing, '2027-01-19');
  assert.equal(nextShift({ '2027-01-18': OFF, '2027-01-19': { kind: 'unknown', code: '' }, '2027-01-20': DAY }, { date: '2027-01-18', time: '09:00' }).missing, '2027-01-19');
  assert.deepEqual(nextShift({ '2027-01-18': OFF, '2027-01-20': OFF }, { date: '2027-01-18', time: '09:00' }), { missing: '2027-01-19' });   // so not "no more shifts"
  assert.equal(savedUpTo({ '2027-01-18': OFF, '2027-01-19': { kind: 'unknown', code: '' } }), '2027-01-18');
  // A swap set by hand months ahead doesn't mean the roster goes that far
  assert.equal(savedUpTo({ '2027-01-18': OFF, '2027-01-19': { ...DAY, byHand: true }, '2027-05-01': { ...DAY, byHand: true } }), '2027-01-19');
  assert.equal(savedUpTo({ '2027-05-01': { ...DAY, byHand: true } }), null);
});

test('a shift that starts before this one ends is pointed out', () => {
  const days = { '2027-01-18': NIGHT, '2027-01-19': DAY };
  assert.equal(nextShift(days, { date: '2027-01-18', time: '20:00' }).also, DAY);
  assert.equal(nextShift({ ...days, '2027-01-19': NIGHT }, { date: '2027-01-18', time: '20:00' }).also, null);
});

test('months start on Monday and have every day once', () => {
  assert.deepEqual([weeksOf('2027-01').length, weeksOf('2027-01')[0][0], weeksOf('2027-01').at(-1).at(-1)], [5, '2026-12-28', '2027-01-31']);
  assert.equal(weeksOf('2027-02').length, 4);    // 1 February 2027 is a Monday
  assert.equal(weeksOf('2027-05').length, 6);
  for (let month = '2026-12'; month < '2032-01'; month = addMonths(month, 1)) {
    const shown = weeksOf(month).flat().filter(d => d.startsWith(month));
    assert.equal(shown.length, new Set(shown).size);
    assert.equal(shown.length, new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate(), month);
  }
  assert.deepEqual([addMonths('2026-12', 1), addMonths('2027-01', -1)], ['2027-01', '2026-12']);
});

test('setting a day by hand offers the times they usually do', () => {
  const short = { ...DAY, times: { start: '07:00', end: '15:30' } };
  assert.deepEqual(usualTimes({ '2027-01-18': short, '2027-01-19': short, '2027-01-20': DAY }, 'day', 'Day shift'), short.times);
  assert.deepEqual(usualTimes({ '2027-01-18': { ...short, title: 'E shift' } }, 'day', 'Day shift'), DAY.times);   // another kind of shift
  assert.deepEqual(usualTimes({}, 'night', 'Night shift'), NIGHT.times);
  assert.equal(entryByHand({ kind: 'shift', title: 'Shift', start: '22:00', end: '06:00' }).shift, 'night');
  assert.equal(dayWords(entryFor({ date: '2027-01-18', ...DAY })), 'Day shift, 7 am to 7:30 pm');
  assert.equal(dayWords({ kind: 'none', code: 'DO' }), 'Day off');
});

test('only what the app would have written gets in from a backup', () => {
  const good = { days: { '2027-01-18': DAY, '2027-01-19': { ...OFF, byHand: true } }, times: ['D 07:00-19:30'] };
  assert.deepEqual(cleanData(good), good);
  assert.deepEqual(cleanData({ ...good, extra: 1, days: { '2027-01-18': { ...DAY, note: '<b>' } } }).days['2027-01-18'], DAY);
  const bad = day => assert.equal(cleanData({ days: { '2027-01-18': day }, times: [] }), null, JSON.stringify(day));
  for (const day of [null, 'D', { kind: 'party', code: '' }, { ...DAY, code: 7 }, { ...DAY, title: '' }, { ...DAY, title: 'x'.repeat(41) }, { ...DAY, shift: 'dusk' },
    { ...DAY, times: null }, { ...DAY, times: { start: '7:00', end: '19:30' } }, { ...DAY, times: { start: '07:00', end: '24:30' } }]) bad(day);
  for (const date of ['2027-02-30', '18-01-2027', 'constructor', '__proto__x']) assert.equal(cleanData({ days: { [date]: OFF }, times: [] }), null, date);
  for (const raw of [null, [], 'x', {}, { days: [], times: [] }, { days: {}, times: [1] }, { days: {} }]) assert.equal(cleanData(raw), null);
});
