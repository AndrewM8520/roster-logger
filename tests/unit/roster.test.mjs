import test from 'node:test';
import assert from 'node:assert/strict';
import { readRoster, findRow, RosterError } from '../../app/js/core/roster.js';
import { ME, MY_CELLS, cellsFrom, rosterPages, sampleStaff } from '../make-roster.mjs';

const TODAY = '2026-12-26';
const read = (options, today = TODAY) => readRoster(rosterPages(options), today);
const codes = row => row.cells.map(c => c.text);
const refuses = (options, message) => assert.throws(() => read(options), error => error instanceof RosterError && message.test(error.message));

test('puts every code under its own date', () => {
  const roster = read();
  assert.equal(roster.dates[0], '2027-01-18');
  assert.equal(roster.dates[13], '2027-01-31');
  const { row } = findRow(roster, ME);
  assert.deepEqual(codes(row), MY_CELLS);
  assert.equal(row.hours, 72);
  assert.equal(row.role, 'NG');
  assert.equal(row.page, 3);
  sampleStaff().flat().forEach(person => assert.deepEqual(codes(findRow(roster, person.name).row), person.cells, person.name));
});

test('works out the year, including a roster that runs over New Year', () => {
  assert.equal(read({ first: '2026-12-21' }).dates.at(-1), '2027-01-03');
  assert.equal(read({ first: '2026-12-21' }, '2027-01-02').dates[0], '2026-12-21');
  assert.equal(read({ first: '2028-02-21' }, '2028-02-01').dates[8], '2028-02-29');
});

test('refuses a roster whose days and dates disagree', () => {
  const dayNames = ['TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN', 'MON'];
  refuses({ change: { dayNames } }, /don’t agree/);
  refuses({ change: { dayNames: { 4: 'SAT' } } }, /don’t agree/);
});

test('refuses a header with a date missing or out of line', () => {
  const pages = rosterPages();
  const without = pages.map(p => ({ ...p, items: p.items.filter(i => i.text !== '22-Jan') }));
  assert.throws(() => readRoster(without, TODAY), /can’t match up the days and dates/);
  const moved = pages.map(p => ({ ...p, items: p.items.map(i => (i.text === '22-Jan' ? { ...i, x: i.x + 12 } : i)) }));
  assert.throws(() => readRoster(moved, TODAY), /can’t match up the days and dates/);
});

test('refuses scans, other documents and two rosters in one file', () => {
  assert.throws(() => readRoster([{ number: 1, items: [] }], TODAY), /no text in this PDF/);
  assert.throws(() => readRoster([{ number: 1, items: [{ text: 'Payslip', x: 50, y: 700, width: 30 }] }], TODAY), /doesn’t look like a roster/);
  const both = [...rosterPages(), ...rosterPages({ first: '2027-02-01' })].map((p, i) => ({ ...p, number: i + 1 }));
  assert.throws(() => readRoster(both, TODAY), /different dates/);
});

test('finds a name however it’s punctuated, and never uses a near miss', () => {
  const roster = read();
  for (const name of ['wattle k', 'WATTLE. K', ' Wattle, K. ']) assert.equal(findRow(roster, name).row.name, ME);
  for (const name of ['WATTLE', 'WATTLE J.', 'WATTLE KA']) {
    const found = findRow(roster, name);
    assert.equal(found.row, undefined, name);
    assert.deepEqual(found.suggestions, [ME]);
  }
  // A slip, half a surname, or the first name first
  for (const name of ['WATLE K', 'WATT', 'Kim Wattle']) assert.deepEqual([findRow(roster, name).row, findRow(roster, name).suggestions], [undefined, [ME]], name);
  assert.deepEqual(findRow(roster, 'Kim').suggestions, []);
  assert.match(findRow(roster, 'Kim').problem, /surname first/);
  assert.match(findRow(roster, '  ').problem, /Type your name/);
});

test('won’t choose between two rows with the same name, and says so if it skipped an empty one', () => {
  const staff = sampleStaff();
  staff[1].push({ name: 'WATTLE. K', role: 'RN', cells: MY_CELLS.map(() => '') });
  const { row } = findRow(read({ staff }), ME);
  assert.deepEqual([row.page, row.emptyTwin], [3, 2]);
  staff[1].at(-1).cells = cellsFrom('D| | | | | | | | | | | | | ');
  const found = findRow(read({ staff }), ME);
  assert.equal(found.row, undefined);
  assert.match(found.problem, /2 times \(pages 2 and 3\)/);
});

test('a row with nothing on it, not even a total, can’t be read', () => {
  const blank = MY_CELLS.map(() => '');
  assert.match(findRow(read({ staff: sampleStaff(blank, { hours: null }) }), ME).problem, /nothing I can read next to WATTLE K\. on page 3/);
  assert.equal(findRow(read({ staff: sampleStaff(blank, { hours: '0' }) }), ME).row.hours, 0);
});

test('notices text that’s off centre, between rows or outside the dates', () => {
  const staff = sampleStaff(MY_CELLS, { nudge: { 4: 9 }, extra: [['AL', 560], ['N', 171, 3]] });
  const { row } = findRow(read({ staff }), ME);
  assert.equal(row.cells[4].offCentre, true);
  assert.equal(row.cells[5].offCentre, false);
  assert.deepEqual(row.strays.sort(), ['AL', 'N']);
  assert.equal(row.cells[0].text, 'off');
});
