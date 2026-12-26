import test from 'node:test';
import assert from 'node:assert/strict';
import { dateRange, dayName } from '../../app/js/core/dates.js';

test('a fortnight is named with one month, or both when it crosses over', () => {
  assert.equal(dateRange('2027-01-18', '2027-01-31'), '18 to 31 January');
  assert.equal(dateRange('2026-12-21', '2027-01-03'), '21 December to 3 January');
  assert.equal(dayName('2027-01-18'), 'Mon');
});
