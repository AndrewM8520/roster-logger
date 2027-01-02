// Finds the calendar on a screenshot of Employee Online by its lines and colours, and the boxes
// on it. Works on plain pixels ({ width, height, data }), in fractions of a column's width, so
// the size of the phone doesn't matter. Reading the words is services/screen.js.
import { RosterError } from './roster.js';

export const DIFFERENT = 40;   // out of 255. Less than this could just be a picture's compression
const SHADED = 8;   // the same, but for a big area, where compression hardly shows

const pixel = ({ width, data }, x, y) => { const i = (y * width + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
const spread = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
export const apart = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

// The grid and the bar with the weekdays are the same light grey
const isLine = p => spread(p) <= 20 && Math.max(...p) < 250 && Math.min(...p) > 180;
const SMALLEST = 75;   // dots across one day. The smallest iPhone gives 77, and below this a 9 can look like a 2
const BREAK = 3;   // dots. A picture that's been compressed can have small gaps in its lines
// Holidays are written in blue, over the top of whatever is on that day
const isHoliday = ([r, g, b]) => b > r + 25 && b > g + 12;
export const isGreen = ([r, g, b]) => g > r + 25 && g > b + 25;
export const isGrey = p => spread(p) <= 16;
export const isBrown = ([r, g, b]) => Math.abs(r - g) <= 16 && Math.min(r, g) > b + 15 && Math.max(r, g) < 225;

// Neighbouring numbers that pass a test, as [first, last] pairs
function groups(from, to, test) {
  const found = [];
  for (let i = from; i <= to; i++) {
    if (!test(i)) continue;
    if (found.at(-1)?.[1] === i - 1) found.at(-1)[1] = i;
    else found.push([i, i]);
  }
  return found;
}
function share(from, to, test) {
  let hits = 0;
  for (let i = from; i <= to; i++) if (test(i)) hits++;
  return hits / Math.max(1, to - from + 1);
}

function longestRun(image, y) {
  let best = [0, -1];
  let run = [0, -1];
  for (let x = 0; x < image.width; x++) {
    if (!isLine(pixel(image, x, y))) continue;
    if (x - run[1] > BREAK + 1) run = [x, x];
    else run[1] = x;
    if (run[1] - run[0] > best[1] - best[0]) best = run;
  }
  return best;
}

// Long grey stretches. The top and bottom of the weekday bar are two of them.
function findBands(image) {
  const bands = [];
  for (let y = 0; y < image.height; y++) {
    const [left, right] = longestRun(image, y);
    if (right - left < image.width * 0.4) continue;
    const last = bands.at(-1);
    if (last && last.bottom === y - 1 && Math.abs(last.left - left) <= 3 && Math.abs(last.right - right) <= 3) last.bottom = y;
    else bands.push({ left, right, top: y, bottom: y });
  }
  return bands;
}

export function findGrid(image) {
  const bands = findBands(image);
  for (const bar of bands) {
    const wide = (bar.right - bar.left) / 7;
    // The bar is thick. A week is about as tall as a day is wide, or less than half that with nothing on it
    if (bar.bottom - bar.top < wide * 0.04) continue;
    const lines = groups(bar.bottom + 2, image.height - 1, y => share(bar.left + 2, bar.right - 2, x => isLine(pixel(image, x, y))) > 0.93);
    const weeks = [];
    let top = bar.bottom + 1;
    for (const [first, last] of lines) {
      const tall = first - top;
      // A phone that has to shrink the page can leave a pale seam between the bar and its own edge.
      // The weekday names are taller than this, so the bar's top half isn't mistaken for all of it.
      if (tall <= wide * 0.04) { top = last + 1; continue; }
      const edges = tall >= wide * 0.3 && tall <= wide * 1.7 && findColumns(image, bar, top, first - 1);
      if (!edges) break;
      weeks.push({ top, bottom: first - 1, edges });
      top = last + 1;
    }
    if (!weeks.length) continue;
    if (wide < SMALLEST) throw new RosterError('This picture is too small to read safely. Choose the screenshot itself from your photos, not a copy that was sent in a chat.');

    // If the sides carry on below the last line, or the picture ends there, there could be another week
    const below = top + Math.max(3, Math.round(wide * 0.03));
    const carriesOn = below >= image.height || [bar.left, bar.right].some(edge => [-1, 0, 1, 2].some(d => {
      const x = Math.min(image.width - 1, Math.max(0, edge + d));
      return share(top + 1, below, y => isLine(pixel(image, x, y))) === 1;
    }));
    if (carriesOn) throw new RosterError('I can’t see the bottom of the calendar, so a week could be missing. Close anything that’s open on top, move the page until every week is showing, then take another screenshot.');

    const barTop = bands.find(b => b.top <= bar.top && b.top > bar.top - wide * 0.6 && Math.abs(b.left - bar.left) <= 3 && Math.abs(b.right - bar.right) <= 3).top;
    return {
      left: bar.left, right: bar.right, top: barTop, wide,
      weeks: weeks.map(week => Array.from({ length: 7 }, (_, i) => ({
        left: week.edges[i] + 3, right: week.edges[i + 1] - 3, top: week.top, bottom: week.bottom,
        joins: i ? groups(week.top, week.bottom, y => isBar(image, week.edges[i], y, wide)) : [],
      }))),
    };
  }
  throw new RosterError('I can’t find the calendar in this picture. Use a screenshot of View Roster on Employee Online, with all seven days and every week showing and nothing open on top.');
}

// Leave for several days is one bar, drawn over the lines between them
function isBar(image, x, y, wide) {
  const reach = Math.max(4, Math.round(wide * 0.05));
  const middle = pixel(image, x, y);
  return Math.min(...middle) < 215 && [-reach, reach].every(by => apart(pixel(image, x + by, y), middle) <= 12);
}

// Where the lines between the days are. They can be a little uneven. null if any of them is missing.
function findColumns(image, { left, right }, top, bottom) {
  const wide = (right - left) / 7;
  const reach = Math.max(2, Math.round(wide * 0.04));
  const edges = [left];
  for (let i = 1; i <= 6; i++) {
    const near = Math.round(left + wide * i);
    let best = { x: null, share: 0.85 };
    for (let x = near - reach; x <= near + reach; x++) {
      const barred = share(top, bottom, y => isBar(image, x, y, wide));
      const line = barred < 0.7 ? share(top, bottom, y => isLine(pixel(image, x, y))) / (1 - barred) : 0;
      if (line > best.share) best = { x, share: line };
    }
    if (best.x === null) return null;
    edges.push(best.x);
  }
  return [...edges, right];
}

function commonest(image, { left, right, top, bottom }) {
  const counts = new Map();
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const key = pixel(image, x, y).map(c => c >> 3).join();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0].split(',').map(c => Number(c) * 8 + 4);
}

// What's in one day's square: where its number is, and each coloured box. joined: it's a bar that
// started on an earlier day.
export function readCell(image, cell, wide) {
  const paper = commonest(image, { ...cell, bottom: cell.top + Math.max(2, Math.round(wide * 0.04)) });
  const inked = (x, y) => apart(pixel(image, x, y), paper) > DIFFERENT;
  const middle = Math.round((cell.left + cell.right) / 2);
  const [first] = groups(cell.top, cell.bottom, y => share(cell.left, middle, x => inked(x, y)) > 0.01);
  const number = first && { left: cell.left, right: middle, top: first[0], bottom: first[1], paper };

  const boxes = groups(cell.top, cell.bottom, y => share(cell.left, cell.right, x => inked(x, y)) > 0.7)
    .filter(([top, bottom]) => bottom - top > wide * 0.12)
    .map(([top, bottom]) => readBox(image, cell, wide, top, bottom, inked));
  if (number) boxes.push(...somethingElse(image, cell, wide, number, paper, boxes));
  return { number, boxes };
}

// Anything else on the day that isn't a box I'd recognise, like one with a very pale colour, or words
// with no box. It can't be read, but the day can't be called a day off either, or said to have only
// one thing on it. A holiday's name by itself doesn't count. Icons hang a little way out of a box.
// It also finds the next week's numbers, if something hid the line between two weeks.
function somethingElse(image, cell, wide, number, paper, boxes) {
  const icons = wide * 0.14;
  const free = [];
  for (let y = number.bottom + Math.round(wide * 0.04); y <= cell.bottom; y++) if (!boxes.some(b => y > b.top - wide * 0.08 && y < b.bottom + icons)) free.push(y);
  let [dark, blue, shaded] = [0, 0, 0];
  for (const y of free) for (let x = cell.left; x <= cell.right; x++) {
    const p = pixel(image, x, y);
    const difference = apart(p, paper);
    if (difference > SHADED) shaded++;
    if (isHoliday(p)) blue++;
    else if (difference > 2.5 * DIFFERENT) dark++;
  }
  const area = wide * wide * 0.12;   // a box is about a third of a day, and a holiday's name covers far less
  return (dark > wide * 0.4 && dark > blue) || shaded > area ? [{ left: cell.left, right: cell.right, top: free[0], bottom: free.at(-1), paper, lines: [], covered: false }] : [];
}

function readBox(image, cell, wide, top, bottom, inked) {
  const middle = Math.round((top + bottom) / 2);
  const across = groups(cell.left, cell.right, x => inked(x, middle));
  const edge = Math.round(wide * 0.045);   // a thin pale line runs around the inside
  const inside = { left: across[0][0] + edge, right: across.at(-1)[1] - edge, top: top + edge, bottom: bottom - edge };
  const paper = commonest(image, inside);
  const isInk = (x, y) => { const p = pixel(image, x, y); return !isHoliday(p) && apart(p, paper) > DIFFERENT; };
  // The words start at the left, and the little icons along the bottom start further over
  const start = inside.left + Math.round(wide * 0.2);
  const lines = groups(inside.top, inside.bottom, y => share(inside.left, start, x => isInk(x, y)) > 0)
    .filter(([a, b]) => b - a >= wide * 0.04)
    .map(([a, b]) => ({ ...inside, top: a, bottom: b, paper }));
  const covered = lines.length > 0 && share(lines[0].top, lines.at(-1).bottom, y => share(inside.left, inside.right, x => isHoliday(pixel(image, x, y))) > 0.01) > 0.1;
  const joined = cell.joins.some(([a, b]) => a <= middle && b >= middle);
  return { ...inside, paper, lines, covered, joined };
}

// One line of words as black on white, with any holiday taken out. faintest leaves out paler things,
// like the outline around the month.
export function inkOf(image, { left, right, top, bottom, paper }, faintest = 0) {
  const [width, height] = [right - left + 1, bottom - top + 1];
  const levels = new Float32Array(width * height);
  let most = 1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = pixel(image, left + x, top + y);
    const difference = isHoliday(p) ? 0 : apart(p, paper);
    const level = difference < faintest ? 0 : difference;
    levels[y * width + x] = level;
    if (level > most) most = level;
  }
  const data = new Uint8ClampedArray(levels.length * 4);
  levels.forEach((level, i) => { data.fill(255 - 255 * (level / most), i * 4, i * 4 + 3); data[i * 4 + 3] = 255; });
  return { width, height, data };
}
