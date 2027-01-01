// Takes the README's screenshots and the home-screen icons, from made-up rosters:
// `npm run screenshots`
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startBrowser } from '../tests/browser/open-app.mjs';
import { cellsFrom } from '../tests/make-roster.mjs';
import { D, N } from '../tests/make-screen.mjs';
import { addDays } from '../app/js/core/dates.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const PHONE = { width: 375, height: 812 };   // an iPhone mini
const browser = await startBrowser();

const shoot = async act => {
  const app = await browser.open({ viewport: PHONE, deviceScaleFactor: 2, colorScheme: 'light' });
  await app.choose({ cells: cellsFrom('R|R| |D|D|N?| | |N^|N^| |AL|AL| '), mine: { hours: '84' } });
  await act(app);
  return (await app.page.screenshot()).toString('base64');
};
// The calendar version, with a made-up month already on it. The times have been confirmed before.
const screenshot = await browser.screenshot({ cells: `${D}|${D}| | |DO|${N}|${N}| | |${D}|E 13:00 - 21:30| | | ` });
const [day, night] = [['D', 'day', 'Day shift', '07:00', '19:30'], ['N', 'night', 'Night shift', '19:00', '07:30']]
  .map(([code, shift, title, start, end]) => ({ kind: 'shift', code, shift, title, times: { start, end } }));
const [off, leave] = [{ kind: 'none', code: '' }, { kind: 'allDay', code: 'AL', title: 'Leave' }];
const month = [day, day, off, off, night, night, off, off, off, day, day, off, off, off, night, night, night, off, off, leave, leave, leave, off, day, day, off, off, off];
const saved = { days: Object.fromEntries(month.map((entry, i) => [addDays('2026-12-28', i), entry])), times: ['D 07:00-19:30', 'N 19:00-07:30'] };
const shootLeopard = async act => {
  const app = await browser.open({ link: 'leopard.html', ward: null, viewport: PHONE, deviceScaleFactor: 2, colorScheme: 'light' });
  await app.page.evaluate(data => localStorage.setItem('my-roster', JSON.stringify({ v: 1, data })), saved);
  await app.page.clock.setSystemTime(new Date('2027-01-05T12:00:00+11:00'));
  await app.page.reload();
  await app.page.waitForSelector('#next');
  await app.page.evaluate(() => document.fonts.ready);
  await act(app);
  return (await app.page.screenshot()).toString('base64');
};
const scrollTo = (page, selector) => page.locator(selector).first().evaluate(e => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 16));

const phones = await Promise.all([
  shoot(() => {}),
  shoot(async ({ page, pick }) => { await pick('code-', 'ICU Night'); await scrollTo(page, '#shifts-title'); }),
  shoot(async ({ page, pick, connect, save }) => { await pick('code-', 'ICU Night'); await connect(); await save(); await page.evaluate(() => window.scrollTo(0, 0)); }),
]);

const leopards = await Promise.all([
  shootLeopard(() => {}),
  shootLeopard(async ({ page }) => { await page.setInputFiles('#file', screenshot); await page.waitForSelector('#roster-title'); }),
  shootLeopard(async ({ page }) => { await page.click('#day-2027-01-12'); await page.click('#change'); await page.check('#is-night'); await scrollTo(page, '#month-title'); }),
]);

const blank = async (width, height, deviceScaleFactor) => {
  const { page } = await browser.open({ viewport: { width, height }, deviceScaleFactor });
  await page.goto('about:blank');
  return page;
};
await mkdir(`${root}docs/images`, { recursive: true });
// The print makes a bigger file, and pre-commit stops anything over 500 KB
for (const [name, pictures, colour, scale] of [['screens', phones, '#d3a3b0', 1.5], ['leopard', leopards, '#e6c79c', 1]]) {
  const sheet = await blank(1280, 924, scale);
  await sheet.setContent(`<style>
    body { margin: 0; height: 924px; display: flex; gap: 32px; align-items: center; justify-content: center; background: ${colour}; }
    img { width: ${PHONE.width}px; border-radius: 32px; }
  </style>${pictures.map(src => `<img src="data:image/png;base64,${src}">`).join('')}`);
  await writeFile(`${root}docs/images/${name}.png`, await sheet.screenshot());
}

const icon = await blank(120, 120, 1.5);
for (const [from, to] of [['icon.svg', 'icon-180.png'], ['icon-leopard.svg', 'icon-leopard-180.png']]) {
  await icon.setContent(`<style>body { margin: 0 } svg { display: block; width: 120px }</style>${await readFile(`${root}app/${from}`, 'utf8')}`);
  await writeFile(`${root}app/${to}`, await icon.screenshot());
}
// Android asks for these two when the calendar goes on a Home Screen
for (const size of [192, 512]) {
  const page = await blank(size, size, 1);
  await page.setContent(`<style>body { margin: 0 } svg { display: block; width: ${size}px }</style>${await readFile(`${root}app/icon-leopard.svg`, 'utf8')}`);
  await writeFile(`${root}app/icon-leopard-${size}.png`, await page.screenshot());
}
await browser.close();
console.log('Saved the screenshots in docs/images and the icons in app');
