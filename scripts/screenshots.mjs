// Takes the README's screenshots and the home-screen icon, from a made-up roster:
// `npm run screenshots`
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startBrowser } from '../tests/browser/open-app.mjs';
import { cellsFrom } from '../tests/make-roster.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const PHONE = { width: 390, height: 844 };
const browser = await startBrowser();

const shoot = async act => {
  const app = await browser.open({ viewport: PHONE, deviceScaleFactor: 2, colorScheme: 'light' });
  await app.choose({ cells: cellsFrom('R|R| |D|D|N?| | |N^|N^| |AL|AL| '), mine: { hours: '84' } });
  await act(app);
  return (await app.page.screenshot()).toString('base64');
};
const scrollTo = (page, selector) => page.locator(selector).first().evaluate(e => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 16));

const phones = await Promise.all([
  shoot(({ page }) => scrollTo(page, '#roster-title')),
  shoot(async ({ page, pick }) => { await pick('code-', 'ICU Night'); await scrollTo(page, '.fortnight'); }),
  shoot(async ({ page, pick, connect, save }) => { await pick('code-', 'ICU Night'); await connect(); await save(); await page.evaluate(() => window.scrollTo(0, 0)); }),
]);

const { page: sheet } = await browser.open({ viewport: { width: 1280, height: 924 }, deviceScaleFactor: 1.5 });
await sheet.goto('about:blank');
await sheet.setContent(`<style>
  body { margin: 0; height: 924px; display: flex; gap: 32px; align-items: center; justify-content: center; background: #c9d5cd; }
  img { width: ${PHONE.width}px; border-radius: 32px; }
</style>${phones.map(src => `<img src="data:image/png;base64,${src}">`).join('')}`);
await mkdir(`${root}docs/images`, { recursive: true });
await writeFile(`${root}docs/images/screens.png`, await sheet.screenshot());

await sheet.setViewportSize({ width: 120, height: 120 });
await sheet.setContent(`<style>body { margin: 0 } svg { display: block; width: 120px }</style>${await readFile(`${root}app/icon.svg`, 'utf8')}`);
await writeFile(`${root}app/icon-180.png`, await sheet.screenshot());
await browser.close();
console.log('Saved docs/images/screens.png and app/icon-180.png');
