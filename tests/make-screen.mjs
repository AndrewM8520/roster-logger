// Makes up screenshots of Employee Online: a page drawn the same way, photographed by the
// browser. Real ones show someone's shifts, so they never go in this repo.
import { addDays } from '../app/js/core/dates.js';

const LOOKS = { D: ['#5fba47', '#000'], N: ['#3f832d', '#fff'], DO: ['#7b7b7b', '#fff'] };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = iso => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

export const D = 'D 07:00 - 19:30';
export const N = 'N 19:00 - 07:30';
// Four weeks from Monday 18 January. '|' between days, and '&' between two things on one day.
export const SAMPLE = `${D}|${D}| | |DO|${N}|${N}| | |${D}|D 10:00 - 14:00| | | | |${N}| | |DO| | | |${D}| | | | | `;

const box = (what, colour) => {
  const [code, times] = [what.split(' ')[0], what.split(' ').slice(1).join(' ')];
  const [paper, ink] = colour ? [colour, '#000'] : LOOKS[code] ?? ['#e8a33d', '#000'];
  return `<div class="box" style="background:${paper};color:${ink}"><b>${code}</b>${times ? `<span>${times}</span><i></i>` : ''}</div>`;
};

export function screenHtml({ cells = SAMPLE, first = '2027-01-18', holidays = {}, colours = {}, title, cutOff = false } = {}) {
  const days = cells.split('|').map(c => c.trim());
  const dates = days.map((_, i) => addDays(first, i));
  const [from, to] = [monthOf(dates[0]), monthOf(dates.at(-1))];
  const rows = [];
  for (let i = 0; i < days.length; i += 7) {
    rows.push(`<tr>${days.slice(i, i + 7).map((day, j) => {
      const date = dates[i + j];
      return `<td><strong>${Number(date.slice(8))}</strong>${day ? day.split('&').map(d => box(d.trim(), colours[date])).join('') : ''}<em>${holidays[date] ?? ''}</em></td>`;
    }).join('')}</tr>`);
  }
  // Drawn at the size a phone shows it: the whole desktop page, shrunk to fit
  return `<!doctype html><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    /* Its own layer, or Windows gives the letters coloured edges that a phone doesn't */
    main { will-change: transform; } body { margin: 0; width: 1070px; font: 15px/1.1 Arial, sans-serif; ${cutOff ? 'height: 780px; overflow: hidden;' : 'min-height: 1200px;'} }
    aside { position: absolute; inset: 60px auto 0 0; width: 262px; height: 1140px; background: #564c62; }
    main { margin-left: 279px; width: 773px; padding-top: 330px; }
    h1 { position: absolute; top: 200px; margin: 0; font-size: 22px; } hr { border: 0; border-top: 1px solid #ddd; margin: 0 0 12px; }
    .top { position: relative; height: 31px; margin-bottom: 13px; font-size: 18px; color: #6f6f6f; line-height: 31px; }
    .top span { position: absolute; left: 50%; transform: translateX(-50%); padding: 0 14px; border: 1px solid #ddd; border-radius: 16px; font-size: 15px; line-height: 29px; color: #333; white-space: nowrap; }
    table { width: 773px; border-collapse: collapse; table-layout: fixed; } th { height: 31px; background: #ddd; color: #444; border: 1px solid #ddd; }
    td { position: relative; height: 104px; border: 1px solid #ddd; padding: 6px; vertical-align: top; } strong { display: block; height: 28px; font-size: 16px; }
    .box { position: relative; height: 53px; margin: 0 -2px 4px; padding: 8px 7px; border-radius: 4px; } .box b, .box span { display: block; line-height: 18px; } .box span { opacity: .8; font-size: 15px; white-space: nowrap; }
    .box:has(b:only-child) { height: 38px; } .box i { position: absolute; right: 8px; bottom: -8px; width: 16px; height: 16px; border: 2px solid #fff; border-radius: 50%; background: #b82780; }
    em { position: absolute; left: 6px; top: 26px; width: 80px; font: bold 11px/14px Arial; color: #5a7599; }
  </style><aside></aside><main><h1>20 Jan 2027</h1><hr><div class="top">100001 WARD 1<span>${title ?? (from === to ? from : `${from} — ${to}`)}</span></div>
  <table><tr>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<th>${d}</th>`).join('')}</tr>${rows.join('')}</table></main>`;
}

// scale 1.2 is a big iPhone, 1.05 a mini and .72 an SE. Safari's engine leaves a table's thin lines
// out at some in-between scales, like .85 and 1.7. iPhones draw at exactly 2 or 3, so the small ones
// are drawn at 2 and then shrunk.
export async function takeScreenshot(browser, { scale = 1.2, type = 'png', quality, cutOff, ...options } = {}) {
  const small = scale < 1;
  const context = await browser.newContext({ viewport: { width: 1070, height: cutOff ? 780 : 1200 }, deviceScaleFactor: small ? 2 : scale });
  const page = await context.newPage();
  await page.setContent(screenHtml({ cutOff, ...options }));
  let buffer = await page.screenshot(small ? {} : { type, ...(quality && { quality }) });
  if (small) {
    const shrunk = await page.evaluate(async ([png, mime, q, by]) => {
      const picture = new Image();
      picture.src = `data:image/png;base64,${png}`;
      await picture.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(picture.width * by), height: Math.round(picture.height * by) });
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL(mime, q).split(',')[1];
    }, [buffer.toString('base64'), `image/${type}`, quality && quality / 100, scale / 2]);
    buffer = Buffer.from(shrunk, 'base64');
  }
  await context.close();
  return { name: `screenshot.${type}`, mimeType: `image/${type}`, buffer };
}
