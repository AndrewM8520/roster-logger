import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, eventFor, plan, verify, describe } from '../../app/js/core/events.js';
import { addDays } from '../../app/js/core/dates.js';

const dates = Array.from({ length: 14 }, (_, i) => addDays('2027-01-18', i));
const shift = (date, kind = 'day', unit = 'ICU') => ({ date, code: kind === 'day' ? 'D' : 'N', kind: 'shift', shift: kind, unit, title: `${unit} ${kind === 'day' ? 'Day' : 'Night'}` });
// What Google sends back: the same event with an offset on each time
const saved = (event, change = {}) => ({
  ...event,
  start: event.start.date ? event.start : { ...event.start, dateTime: `${event.start.dateTime}+11:00` },
  end: event.end.date ? event.end : { ...event.end, dateTime: `${event.end.dateTime}+11:00` },
  ...change,
});
const states = result => Object.fromEntries(result.states);

test('a day shift is 7 am to 7:30 pm with a reminder 30 minutes before', () => {
  const event = eventFor({ ...shift('2027-01-22', 'day', 'HDU'), code: 'DR^', requested: true }, 'Ward 1');
  assert.deepEqual(event.start, { dateTime: '2027-01-22T07:00:00', timeZone: 'Australia/Sydney' });
  assert.deepEqual(event.end, { dateTime: '2027-01-22T19:30:00', timeZone: 'Australia/Sydney' });
  assert.deepEqual(event.reminders, { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] });
  assert.equal(event.summary, 'HDU Day');
  assert.equal(event.description, 'HDU Day (requested)\nOn the roster: DR^');
  assert.equal(event.location, 'Ward 1');
});

test('a night shift ends the next morning, over a month, a year and a clock change', () => {
  for (const [date, next] of [['2027-01-31', '2027-02-01'], ['2026-12-31', '2027-01-01'], ['2027-04-03', '2027-04-04'], ['2028-02-28', '2028-02-29']]) {
    const event = eventFor(shift(date, 'night'));
    assert.equal(event.start.dateTime, `${date}T19:00:00`);
    assert.equal(event.end.dateTime, `${next}T07:30:00`);
  }
});

test('leave is an all-day event with no reminder', () => {
  const event = eventFor({ date: '2027-01-31', code: 'AL', kind: 'allDay', title: 'Annual leave' }, 'Ward 1');
  assert.deepEqual([event.start, event.end], [{ date: '2027-01-31' }, { date: '2027-02-01' }]);
  assert.deepEqual(event.reminders, { useDefault: false, overrides: [] });
  assert.equal(event.location, undefined);
});

test('every event has its own id that Google accepts', () => {
  const events = plan(dates.map(d => shift(d)), '');
  assert.equal(new Set(events.map(e => e.id)).size, 14);
  for (const { id } of events) assert.match(id, /^[a-v0-9]{5,1024}$/);
});

test('an empty calendar gets everything, and the same roster again gets nothing', () => {
  const planned = plan([shift('2027-01-22'), shift('2027-01-23', 'night')], '');
  const first = compare(planned, [], dates);
  assert.deepEqual(first.actions.map(a => a.how), ['insert', 'insert']);
  assert.equal(first.ready, true);
  const again = compare(planned, planned.map(e => saved(e)), dates);
  assert.deepEqual(again.actions, []);
  assert.deepEqual(states(again), { '2027-01-22': 'same', '2027-01-23': 'same' });
});

test('a shift changed by hand is kept unless she says otherwise', () => {
  const planned = plan([shift('2027-01-22')], '');
  const swapped = saved(planned[0], { start: { dateTime: '2027-01-25T07:00:00+11:00' }, end: { dateTime: '2027-01-25T19:30:00+11:00' } });
  const asked = compare(planned, [swapped], dates);
  assert.equal(asked.ready, false);
  assert.deepEqual(asked.actions, []);
  const { id } = asked.questions[0];
  assert.deepEqual(compare(planned, [swapped], dates, { [id]: 'keep' }).actions, []);
  assert.deepEqual(compare(planned, [swapped], dates, { [id]: 'roster' }).actions.map(a => a.how), ['update']);
});

test('a shift deleted by hand isn’t quietly put back', () => {
  const planned = plan([shift('2027-01-22')], '');
  const deleted = { id: planned[0].id, status: 'cancelled' };
  const asked = compare(planned, [deleted], dates);
  assert.equal(asked.ready, false);
  const { id } = asked.questions[0];
  assert.deepEqual(compare(planned, [deleted], dates, { [id]: 'leave' }).actions, []);
  const again = compare(planned, [deleted], dates, { [id]: 'add' }).actions[0];
  assert.equal(again.how, 'update');
  assert.equal(again.event.status, 'confirmed');
});

test('a shift that’s gone from the roster is only removed if she says so', () => {
  const [gone, earlier] = plan([shift('2027-01-22'), shift('2027-01-10')], '').map(e => saved(e));
  const asked = compare([], [gone, earlier], dates);
  assert.deepEqual(asked.questions.map(q => q.id), [`extra-${gone.id}`]);
  assert.deepEqual(compare([], [gone, earlier], dates, { [`extra-${gone.id}`]: 'keep' }).actions, []);
  assert.deepEqual(compare([], [gone, earlier], dates, { [`extra-${gone.id}`]: 'remove' }).actions.map(a => [a.how, a.id]), [['delete', gone.id]]);
});

test('asks before adding over a shift she put in herself, or last roster’s final night', () => {
  const planned = plan([shift('2027-01-18')], '');
  const byHand = { id: 'abc123', status: 'confirmed', summary: 'Swap', start: { dateTime: '2027-01-18T13:00:00+11:00' }, end: { dateTime: '2027-01-18T21:00:00+11:00' } };
  const lastNight = saved(eventFor(shift('2027-01-17', 'night')));
  for (const other of [byHand, lastNight]) {
    const asked = compare(planned, [other], dates);
    assert.equal(asked.ready, false);
    assert.deepEqual(asked.actions, []);
    assert.equal(compare(planned, [other], dates, { [asked.questions[0].id]: 'add' }).actions.length, 1);
    assert.equal(compare(planned, [other], dates, { [asked.questions[0].id]: 'leave' }).actions.length, 0);
  }
  // Both are named, and dealing with one of them makes it a new question
  const both = compare(planned, [byHand, lastNight], dates).questions;
  assert.deepEqual([both.length, both[0].text], [1, 'That’s Swap, Mon 18 Jan, 1 pm to 9 pm and ICU Night, Sun 17 Jan, 7 pm to 7:30 am.']);
  assert.notEqual(both[0].id, compare(planned, [byHand], dates).questions[0].id);
  const before = { ...byHand, start: { dateTime: '2027-01-18T01:00:00+11:00' }, end: { dateTime: '2027-01-18T07:00:00+11:00' } };
  assert.equal(compare(planned, [before], dates).ready, true);
});

test('asks before adding a shift on a day with something all day, like sick leave she put in', () => {
  const planned = plan([shift('2027-01-18'), shift('2027-01-19', 'night')], '');
  const sick = { id: 'sick1', status: 'confirmed', summary: 'Sick leave', start: { date: '2027-01-18' }, end: { date: '2027-01-19' } };
  assert.deepEqual(compare(planned, [sick], dates).questions.map(q => q.text), ['That’s Sick leave, Mon 18 Jan, all day.']);
});

test('checking after saving catches anything missing, moved or without its reminder', () => {
  const planned = plan([shift('2027-01-22'), shift('2027-01-23', 'night')], '');
  const { actions } = compare(planned, [], dates);
  const good = planned.map(e => saved(e));
  assert.deepEqual(verify(actions, good), []);
  assert.deepEqual(verify(actions, [good[0]]).map(a => a.id), [good[1].id]);
  assert.equal(verify(actions, [good[0], { ...good[1], status: 'cancelled' }]).length, 1);
  assert.equal(verify(actions, [good[0], { ...good[1], start: { dateTime: '2027-01-23T18:00:00+11:00' } }]).length, 1);
  assert.equal(verify(actions, [good[0], { ...good[1], reminders: { useDefault: true } }]).length, 1);
  assert.equal(verify([{ how: 'delete', id: good[0].id }], good).length, 1);
  assert.equal(verify([{ how: 'delete', id: good[0].id }], []).length, 0);
});

test('describes an event the way a person would', () => {
  assert.equal(describe(saved(eventFor(shift('2027-01-23', 'night')))), 'ICU Night, Sat 23 Jan, 7 pm to 7:30 am');
  assert.equal(describe({ id: 'x', status: 'cancelled' }), 'an event');
});
