import test from 'node:test';
import assert from 'node:assert/strict';
import { clockTime, dateRange, dayName } from '../../app/js/core/dates.js';

test('a fortnight is named with one month, or both when it crosses over', () => {
  assert.equal(dateRange('2027-01-18', '2027-01-31'), '18 to 31 January');
  assert.equal(dateRange('2026-12-21', '2027-01-03'), '21 December to 3 January');
  assert.equal(dayName('2027-01-18'), 'Mon');
});

test('times are written the way people say them', () => {
  assert.deepEqual(['00:00', '07:00', '07:30', '12:00', '19:05'].map(clockTime), ['12 am', '7 am', '7:30 am', '12 pm', '7:05 pm']);
});
