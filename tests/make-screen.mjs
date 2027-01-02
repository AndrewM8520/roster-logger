// Makes up screenshots of Employee Online: a page drawn the same way, photographed by the
// browser. Real ones show someone's shifts, so they never go in this repo.
import { addDays, shortDate } from '../app/js/core/dates.js';

const LOOKS = { D: ['#5fba47', '#000'], N: ['#3f832d', '#fff'], A: ['#5fba47', '#000'], DO: ['#7b7b7b', '#fff'], ANNUAL: ['#bbb79c', '#000'], SICK: ['#bbb79c', '#000'] };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = iso => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

export const D = 'D 07:00 - 19:30';
export const N = 'N 19:00 - 07:30';
export const LONG_WARD = 'MADE UP HOSPITAL General Ward';   // long enough to be printed over the start of the month
// Four weeks from Monday 18 January. '|' between days, and '&' between two things on one day. A bar
// over several days is 'ANNUAL*2', on the first of them.
export const SAMPLE = `${D}|${D}| | |DO|${N}|${N}| | |${D}|D 10:00 - 14:00| | | | |${N}| | |DO| | | |${D}| | | | | `;

const DAY_WIDE = 773 / 7;
const box = (what, colour) => {
  const [, code, days = 1, times] = what.match(/^(\S+?)(?:\*(\d))?(?: (.*))?$/);
  const [paper, ink] = colour ? [colour, '#000'] : LOOKS[code] ?? ['#e8a33d', '#000'];
  return `<div class="box" style="background:${paper};color:${ink}${days > 1 ? `;z-index:1;width:calc(100% + 4px + ${(days - 1) * DAY_WIDE}px)` : ''}"><b>${code}</b>${times ? `<span>${times}</span><i></i>` : ''}</div>`;
};

export function screenHtml({ cells = SAMPLE, first = '2027-01-18', holidays = {}, colours = {}, title, ward = 'WARD 1', picked = addDays(first, 2), popUp = false, cutOff = 0, odd = false } = {}) {
  const days = cells.split('|').map(c => c.trim());
  while (!odd && days.length % 14) days.push('');   // they come two or four weeks at a time
  const dates = days.map((_, i) => addDays(first, i));
  const [from, to] = [monthOf(dates[0]), monthOf(dates.at(-1))];
  const rows = [];
  for (let i = 0; i < days.length; i += 7) {
    rows.push(`<tr${days.slice(i, i + 7).some(Boolean) ? '' : ' class="bare"'}>${days.slice(i, i + 7).map((day, j) => {
      const date = dates[i + j];
      return `<td><strong>${Number(date.slice(8))}</strong>${day ? day.split('&').map((d, n) => box(d.trim(), [colours[date] ?? ''].flat()[n] ?? '')).join('') : ''}<em>${holidays[date] ?? ''}</em></td>`;
    }).join('')}</tr>`);
  }
  // Drawn at the size a phone shows it: the whole desktop page, shrunk to fit
  return `<!doctype html><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    /* Its own layer, or Windows gives the letters coloured edges that a phone doesn't */
    main { will-change: transform; } body { margin: 0; width: 1070px; font: 15px/1.1 Arial, sans-serif; ${cutOff ? `height: ${cutOff}px; overflow: hidden;` : 'min-height: 1200px;'} }
    aside { position: absolute; inset: 60px auto 0 0; width: 262px; height: 1140px; background: #564c62; }
    main { margin-left: 279px; width: 773px; padding-top: 330px; }
    h1 { position: absolute; top: 279px; margin: 0; font-size: 22px; font-weight: normal; line-height: 24px; white-space: nowrap; } h1 i { display: inline-block; width: 31px; height: 39px; margin: -8px 4px -8px 0; border: 1px solid #ccc; border-radius: 4px; vertical-align: middle; } h1 i + i { margin-right: 8px; } hr { border: 0; border-top: 1px solid #ddd; margin: 0 0 12px; }
    .top { position: relative; height: 31px; margin-bottom: 13px; font-size: 18px; color: #6f6f6f; line-height: 31px; }
    .top span { position: absolute; left: 50%; transform: translateX(-50%); padding: 0 14px; border: 1px solid #ddd; border-radius: 16px; font-size: 15px; line-height: 29px; color: #333; white-space: nowrap; }
    table { width: 773px; border-collapse: collapse; table-layout: fixed; } th { height: 31px; background: #ddd; color: #444; border: 1px solid #ddd; }
    td { position: relative; height: 104px; border: 1px solid #ddd; padding: 6px; vertical-align: top; } strong { display: block; height: 28px; font-size: 16px; }
    .bare td { height: 38px; padding-block: 6px 0; } .bare strong { height: 20px; } .bare em { max-height: 20px; overflow: hidden; }
    .box { position: relative; height: 53px; margin: 0 -2px 4px; padding: 8px 7px; border-radius: 4px; } .box b, .box span { display: block; line-height: 18px; } .box span { opacity: .8; font-size: 15px; white-space: nowrap; }
    .box:has(b:only-child) { height: 38px; } .box i { position: absolute; right: 8px; bottom: -8px; width: 16px; height: 16px; border: 2px solid #fff; border-radius: 50%; background: #b82780; }
    .pop-up { position: absolute; top: 500px; left: 30px; width: 690px; height: 340px; background: #fff; border: 1px solid #ccc; } .pop-up b { display: block; padding: 12px; background: #327bd2; color: #fff; }
    em { position: absolute; left: 6px; top: 26px; width: 80px; font: bold 11px/14px Arial; color: #5a7599; }
  </style><aside></aside><main><h1><i></i><i></i>${picked && `${shortDate(picked).padStart(6, '0')} ${picked.slice(0, 4)}`}</h1><hr><div class="top">100001 ${ward}<span>${title ?? (from === to ? from : `${from} — ${to}`)}</span></div>
  <table><tr>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<th>${d}</th>`).join('')}</tr>${rows.join('')}</table></main>${popUp ? '<div class="pop-up"><b>Day : 18 Jan, 2027</b></div>' : ''}`;
}

// Runs in the page. Each new dot is the average of the ones it replaces, worked out here because
// browsers shrink pictures in their own ways, and some skip over thin lines.
async function shrink([png, mime, quality, by]) {
  const picture = new Image();
  picture.src = `data:image/png;base64,${png}`;
  await picture.decode();
  const from = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height });
  from.getContext('2d').drawImage(picture, 0, 0);
  // One direction, then the other. step is how far apart neighbours are in the list of dots.
  const squeeze = (dots, length, step, rows, rowStep) => {
    const short = Math.round(length * by);
    const out = new Float32Array(short * rows * 3);
    const [outStep, outRowStep] = step === 1 ? [1, short] : [rows, 1];
    for (let i = 0; i < short; i++) {
      const [start, end] = [i / by, Math.min(length, (i + 1) / by)];
      for (let j = Math.floor(start); j < end; j++) {
        const part = (Math.min(end, j + 1) - Math.max(start, j)) / (end - start);
        for (let row = 0; row < rows; row++) for (let c = 0; c < 3; c++) out[(i * outStep + row * outRowStep) * 3 + c] += part * dots[(j * step + row * rowStep) * 3 + c];
      }
    }
    return out;
  };
  const { width, height } = from;
  const { data } = from.getContext('2d').getImageData(0, 0, width, height);
  const dots = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) for (let c = 0; c < 3; c++) dots[i * 3 + c] = data[i * 4 + c];
  const [w, h] = [Math.round(width * by), Math.round(height * by)];
  const small = squeeze(squeeze(dots, width, 1, height, width), height, w, w, 1);
  const image = new ImageData(w, h);
  for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) image.data[i * 4 + c] = Math.round(small[i * 3 + c]); image.data[i * 4 + 3] = 255; }
  const to = Object.assign(document.createElement('canvas'), { width: w, height: h });
  to.getContext('2d').putImageData(image, 0, 0);
  return to.toDataURL(mime, quality).split(',')[1];
}

// scale 1.2 is a big iPhone, 1.05 a mini and .72 an SE. Safari's engine leaves a table's thin lines
// out at some in-between scales, like .85 and 1.7. iPhones draw at exactly 2 or 3, so the small ones
// are drawn at 2 and then shrunk.
export async function takeScreenshot(browser, { scale = 1.2, type = 'png', quality, cutOff, ...options } = {}) {
  const small = scale < 1;
  const context = await browser.newContext({ viewport: { width: 1070, height: cutOff || 1200 }, deviceScaleFactor: small ? 2 : scale });
  const page = await context.newPage();
  await page.setContent(screenHtml({ cutOff, ...options }));
  let buffer = await page.screenshot(small ? {} : { type, ...(quality && { quality }) });
  if (small) {
    const shrunk = await page.evaluate(shrink, [buffer.toString('base64'), `image/${type}`, quality && quality / 100, scale / 2]);
    buffer = Buffer.from(shrunk, 'base64');
  }
  await context.close();
  return { name: `screenshot.${type}`, mimeType: `image/${type}`, buffer };
}
