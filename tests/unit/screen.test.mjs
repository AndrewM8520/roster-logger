import test from 'node:test';
import assert from 'node:assert/strict';
import { findGrid, readCell } from '../../app/js/core/screen.js';

const LINE = [221, 221, 221];
const GREEN = [95, 186, 71];
// Draws a calendar straight into pixels: a weekday bar, two weeks, and one green box on the second day
function draw({ wide = 100, tall = 94, columns = Array.from({ length: 8 }, (_, i) => i * wide), line = LINE, seam = 0, cutOff = false, missing = null, pale = 0, holiday = 0 } = {}) {
  const [width, height] = [columns[7] + 60, 420];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const fill = (x1, y1, x2, y2, colour) => { for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) data.set(colour, (y * width + x) * 4); };
  const [left, top] = [30, 100];
  const right = left + columns[7];
  fill(left, top, right + 1, top + 28, LINE);
  for (let day = 0; day < 7; day++) fill(left + columns[day] + 35, top + 9, left + columns[day] + 65, top + 19, [60, 60, 60]);
  let y = top + 28;
  if (seam) { fill(left, y + seam, right + 1, y + seam + 1, line); y += seam + 1; }
  const body = y;
  for (let week = 1; week <= 2; week++) fill(left, body + tall * week, right + 1, body + tall * week + 1, line);
  const bottom = body + tall * 2 + (cutOff ? 60 : 1);
  columns.forEach((x, i) => { if (i !== missing) fill(left + x, body, left + x + 1, bottom, line); });
  fill(left + columns[1] + 6, body + Math.round(tall * 0.35), left + columns[2] - 6, body + Math.round(tall * 0.83), GREEN);
  fill(left + columns[1] + 14, body + Math.round(tall * 0.45), left + columns[1] + 22, body + Math.round(tall * 0.55), [0, 0, 0]);
  // On the fourth day: writing on a box too pale to be sure of, or a holiday's name
  if (pale) fill(left + columns[3] + 6, body + Math.round(tall * 0.35), left + columns[4] - 6, body + Math.round(tall * 0.83), [244, 250, 243]);
  if (pale) fill(left + columns[3] + 14, body + Math.round(tall * 0.45), left + columns[3] + 24, body + Math.round(tall * 0.55), [0, 0, 0]);
  if (holiday) fill(left + columns[3] + 8, body + Math.round(tall * 0.3), left + columns[3] + 60, body + Math.round(tall * 0.34), [90, 117, 153]);
  fill(left + columns[3] + 6, body + 8, left + columns[3] + 16, body + 20, [40, 40, 40]);   // its day number
  return { width, height, data };
}
const boxes = image => { const grid = findGrid(image); return grid.weeks.map(week => week.map(cell => readCell(image, cell, grid.wide).boxes.length).join('')); };

test('finds each week and day, and what’s on it', () => {
  assert.deepEqual(boxes(draw()), ['0100000', '0000000']);
  assert.deepEqual(boxes(draw({ wide: 140, tall: 130 })), ['0100000', '0000000']);
});

test('the ways different phones draw the same calendar don’t matter', () => {
  for (const [name, options] of Object.entries({
    'a pale seam under the bar': { seam: 1 },
    'a wider seam': { seam: 3 },
    'faint lines': { line: [246, 246, 246] },
    'uneven columns': { columns: [0, 98, 196, 296, 396, 498, 600, 700] },
  })) assert.deepEqual(boxes(draw(options)), ['0100000', '0000000'], name);
});

test('writing on a day with no box I know is never passed over, but a holiday’s name is', () => {
  assert.deepEqual(boxes(draw({ pale: 1 })), ['0101000', '0000000']);
  assert.deepEqual(boxes(draw({ holiday: 1 })), ['0100000', '0000000']);
});

test('the month is looked for just above the weekdays', () => {
  for (const options of [{}, { seam: 1 }, { wide: 140, tall: 130 }]) assert.equal(findGrid(draw(options)).top, 100);
});

test('part of a calendar, or something else, is refused', () => {
  assert.throws(() => findGrid(draw({ cutOff: true })), /can’t see the bottom of the calendar/);
  assert.throws(() => findGrid(draw({ missing: 3 })), /can’t find the calendar/);
  assert.throws(() => findGrid(draw({ wide: 70, tall: 66 })), /too small to read safely/);
  const blank = { width: 300, height: 300, data: new Uint8ClampedArray(300 * 300 * 4).fill(255) };
  assert.throws(() => findGrid(blank), /can’t find the calendar/);
});
