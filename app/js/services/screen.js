// Reads a screenshot of Employee Online on this device with Tesseract, a text reader that comes
// with the page. It isn't the kind of AI you can talk to, and nothing here sends anything anywhere.
import { DIFFERENT, findGrid, inkOf, readCell } from '../core/screen.js';
import { RosterError } from '../core/roster.js';

const vendor = file => new URL(`../../vendor/${file}`, import.meta.url).href;
const BIGGEST = 20_000_000;
const MOST_PIXELS = 40_000_000;
const TALL = 36;   // dots. Tesseract does best with capitals about this high
const ONE_LINE = '7';

// Several megabytes, so it's only fetched once someone picks a screenshot, and kept for the next one
let loading = null;
const reader = () => {
  loading ??= import('../../vendor/tesseract.esm.min.js').then(({ default: tesseract }) => tesseract.createWorker('eng', tesseract.OEM.LSTM_ONLY, {
    // Without these it would fetch its parts from someone else's site
    workerPath: vendor('tesseract-worker.min.js'), corePath: vendor('tesseract-core'), langPath: vendor('tesseract-core'),
    workerBlobURL: false, cacheMethod: 'none',
  }));
  loading.catch(() => { loading = null; });
  return loading.catch(() => { throw new RosterError('The part that reads screenshots hasn’t loaded. Check your connection, then try again.'); });
};

export async function openScreen(file) {
  if (file.size > BIGGEST) throw new RosterError('That file is too big to be a screenshot.');
  if (file.type === 'application/pdf') throw new RosterError('That’s a PDF. This page reads screenshots of Employee Online.');
  const worker = reader();
  worker.catch(() => {});   // reported below, if the picture is any good
  const picture = await createImageBitmap(file).catch(() => { throw new RosterError('I can’t open that picture. Choose the screenshot from your photos.'); });
  if (picture.width * picture.height > MOST_PIXELS) throw new RosterError('That picture is too big to be a screenshot.');
  const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(picture, 0, 0);
  picture.close();
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const grid = findGrid(image);

  const read = reads(await worker);
  const title = await read([inkOf(image, {
    left: grid.left, right: grid.right, top: Math.max(0, Math.round(grid.top - grid.wide * 0.42)), bottom: grid.top - Math.round(grid.wide * 0.08), paper: [255, 255, 255],
  }, DIFFERENT)], grid.wide * 0.1);
  const picked = await readPicked(image, grid, read);

  const cells = [];
  const numbers = [];
  for (const week of grid.weeks) {
    const found = week.map(place => readCell(image, place, grid.wide));
    // All seven day numbers at once, because a 7 or an 11 by itself is easy to misread. Twice, at
    // different spacings, and the spaces don't matter.
    const printed = found.map(cell => cell.number).filter(Boolean);
    const tries = [];
    for (const gap of [20, 45]) if (printed.length) tries.push((await read(printed.map(n => inkOf(image, n)), printed[0].bottom - printed[0].top, '0123456789 ', gap)).text.replace(/\s/g, ''));
    numbers.push(tries);
    for (const [day, { boxes }] of found.entries()) {
      const cell = [];
      for (const { top, bottom, lines, paper, covered, joined } of boxes) {
        // A bar over several days only has its words on the first of them
        const start = joined ? found[day - 1].boxes.findIndex(b => b.top < bottom && b.bottom > top) : -1;
        if (start >= 0) {
          const first = cells.at(-1)[start];
          first.long = true;
          cell.push({ ...first, covered: covered || first.covered });
          continue;
        }
        const words = lines.slice(0, 2).map(part => inkOf(image, part));
        const tall = lines.length && lines[0].bottom - lines[0].top;
        const { text, sure } = lines.length ? await read(words, tall) : { text: '', sure: 0 };
        // The times are read a second time by themselves, and the two have to agree
        const again = words[1] ? (await read([words[1]], tall, '0123456789:-')).text : '';
        cell.push({ text, sure: lines.length > 2 ? 0 : sure, again, paper, covered, long: false });   // a third line has never been seen
      }
      cells.push(cell);
    }
  }
  return { title: title.text, picked, numbers, cells, weeks: grid.weeks.map(week => cut(canvas, grid, week)) };
}

// The date beside the arrows, like '03 Feb 2027'. A long ward name can be printed over the month, and
// this is always clear. It's read at two sizes, and they have to agree. '' if it isn't there.
async function readPicked(image, { left, top, wide }, read) {
  const at = by => Math.round(wide * by);
  if (top < at(1.05)) return '';
  const ink = inkOf(image, { left: left + at(0.62), right: left + at(2.2), top: top - at(1.05), bottom: top - at(0.7), paper: [255, 255, 255] }, 3 * DIFFERENT);
  const found = [];
  for (const tall of [0.14, 0.18]) found.push((await read([ink], wide * tall)).text.match(/^\W*(\d\d? [a-z]{3} 20\d\d)\b/i)?.[1] ?? '');
  return found[0] === found[1] ? found[0] : '';
}

// Gives pieces of ink to Tesseract side by side on one line, at the size it likes
const reads = worker => {
  let allowed = null;
  return async (parts, tall, only = '', gap = 20) => {
    if (only !== allowed) await worker.setParameters({ tessedit_pageseg_mode: ONE_LINE, tessedit_char_whitelist: only });
    allowed = only;
    const { data } = await worker.recognize(line(parts, TALL / tall, gap));
    return { text: data.text.trim(), sure: data.confidence };
  };
};

function line(parts, scale, gap) {
  const trimmed = parts.map(trim);
  const wide = trimmed.reduce((sum, p) => sum + p.width * scale + gap, gap);
  const high = Math.max(...trimmed.map(p => p.height * scale)) + 2 * gap;
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(wide), height: Math.ceil(high) });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  let x = gap;
  for (const part of trimmed) {
    ctx.drawImage(part, x, high - gap - part.height * scale, part.width * scale, part.height * scale);
    x += part.width * scale + gap;
  }
  return canvas;
}

function trim({ width, height, data }) {
  let [left, right] = [width, -1];
  for (let i = 0; i < data.length; i += 4) if (data[i] < 160) { const x = (i / 4) % width; left = Math.min(left, x); right = Math.max(right, x); }
  if (right < left) [left, right] = [0, 0];
  const canvas = Object.assign(document.createElement('canvas'), { width: right - left + 3, height });
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 1 - left, 0);
  return canvas;
}

// A week from the screenshot, to compare with what was read
function cut(from, { left, right }, week) {
  const [width, height] = [right - left + 1, week[0].bottom - week[0].top + 1];
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').drawImage(from, left, week[0].top, width, height, 0, 0, width, height);
  return canvas;
}
